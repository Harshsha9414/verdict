// Package api implements POST /api/decide: parse multipart, validate, call
// the upstream client once, and write JSON. Nothing is stored.
package api

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"strconv"
	"strings"
	"time"

	"decisions-checklist/internal/decisions"
	"decisions-checklist/internal/media"
)

const (
	maxQuestionsBytes  = 8 << 20
	maxResolutionBytes = 64

	rateLimitedMessage = "The free tier allows 200 requests and 50,000 tokens a minute. Try again in about a minute."
	timeoutMessage     = "Google did not answer within two minutes. A large video or PDF is the usual cause."
	upstreamMessage    = "Google returned an unexpected response. Nothing was stored. Try again shortly."
	rejectedMessage    = "Google rejected the request. The usual cause is a file and question set larger than the 262,144 token window; split the file and try again. Nothing was stored."
	bodyLimitMessage   = "The request is larger than the 110 MB request limit. Nothing was uploaded."
)

// Decider is the one upstream operation the handler needs. *decisions.Client
// satisfies it; tests point it at a fake upstream.
type Decider interface {
	Decide(ctx context.Context, in decisions.UpstreamInput, questions json.RawMessage) (*decisions.Result, error)
}

var _ Decider = (*decisions.Client)(nil)

// Handler serves POST /api/decide.
type Handler struct {
	decider Decider
	logger  *slog.Logger
}

// NewHandler builds the handler around a shared upstream client and logger.
func NewHandler(decider Decider, logger *slog.Logger) *Handler {
	if logger == nil {
		logger = slog.Default()
	}
	return &Handler{decider: decider, logger: logger}
}

// Request-body and questions-payload caps are variables so tests can lower
// them; production keeps the documented 110 MB and 8 MB limits.
var maxRequestBodyBytes int64 = media.MaxRequestBodyBytes
var maxQuestionsPayloadBytes int64 = maxQuestionsBytes

type logMeta struct {
	requestID        string
	mimeType         string
	byteSize         int64
	totalInputTokens int
	elapsedMs        int64
	upstreamStatus   int
	errorCode        string
}

type decideResponse struct {
	Answers   map[string]json.RawMessage `json:"answers"`
	Usage     json.RawMessage            `json:"usage"`
	ElapsedMs int64                      `json:"elapsed_ms"`
}

// responseRecorder records the status for metadata-only logging.
type responseRecorder struct {
	http.ResponseWriter
	status int
}

func (r *responseRecorder) WriteHeader(code int) {
	if r.status == 0 {
		r.status = code
	}
	r.ResponseWriter.WriteHeader(code)
}

func (r *responseRecorder) Write(b []byte) (int, error) {
	if r.status == 0 {
		r.status = http.StatusOK
	}
	return r.ResponseWriter.Write(b)
}

// ServeHTTP handles one decide request. Exactly one upstream call happens on
// the success path; every failure returns {error:{code,message}} and never
// echoes the request or an upstream body.
func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	rec := &responseRecorder{ResponseWriter: w}
	meta := logMeta{requestID: newRequestID()}
	rec.Header().Set("X-Request-Id", meta.requestID)
	defer func() {
		h.logger.Info("decide_request",
			"request_id", meta.requestID,
			"method", r.Method,
			"status", rec.status,
			"error_code", meta.errorCode,
			"mime_type", meta.mimeType,
			"byte_size", meta.byteSize,
			"upstream_status", meta.upstreamStatus,
			"total_input_tokens", meta.totalInputTokens,
			"elapsed_ms", meta.elapsedMs,
		)
	}()
	fail := func(code ErrorCode, msg string) {
		meta.errorCode = string(code)
		WriteError(rec, code, msg)
	}

	if r.Method != http.MethodPost {
		rec.Header().Set("Allow", http.MethodPost)
		fail(ErrMethodNotAllowed, "Use POST with multipart/form-data.")
		return
	}

	// Cap the request body so a hostile upload cannot exhaust memory. A
	// 100 MB file plus multipart overhead fits inside 110 MB.
	r.Body = http.MaxBytesReader(rec, r.Body, maxRequestBodyBytes)

	mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mediaType != "multipart/form-data" {
		fail(ErrEmptyFile, "The request must be multipart/form-data with a file and questions. Nothing was uploaded.")
		return
	}
	reader, err := r.MultipartReader()
	if err != nil {
		fail(ErrEmptyFile, "The request body did not parse as multipart. Nothing was uploaded.")
		return
	}

	var (
		haveFile, haveQuestions, haveResolution bool
		fileBytes                               []byte
		fileInfo                                media.TypeInfo
		questionsRaw                            []byte
		resolution                              string
	)

	for {
		part, perr := reader.NextPart()
		if perr == io.EOF {
			break
		}
		if perr != nil {
			code, msg := classifyReadError(perr)
			fail(code, msg)
			return
		}
		switch part.FormName() {
		case "file":
			if haveFile {
				fail(ErrBadRequest, "Only one file may be sent per request.")
				return
			}
			filename := part.FileName()
			info, rerr := media.Resolve(part.Header.Get("Content-Type"), filename)
			if rerr != nil {
				fail(ErrUnsupportedMedia, rerr.Error())
				return
			}
			capBytes := info.MaxBytes
			data, readErr := io.ReadAll(io.LimitReader(part, capBytes+1))
			if readErr != nil {
				code, msg := classifyReadError(readErr)
				fail(code, msg)
				return
			}
			if int64(len(data)) > capBytes {
				// Drain the rest (without keeping it) so the message can name
				// the file's actual size, as the oversize copy requires.
				rest, drainErr := io.Copy(io.Discard, part)
				if drainErr != nil {
					var mbe *http.MaxBytesError
					if errors.As(drainErr, &mbe) {
						fail(ErrFileTooLarge, bodyLimitMessage)
						return
					}
				}
				fail(ErrFileTooLarge, media.OversizeMessage(info, int64(len(data))+rest))
				return
			}
			if len(data) == 0 {
				fail(ErrEmptyFile, "The file is empty (0 bytes). Nothing was uploaded.")
				return
			}
			haveFile = true
			fileBytes = data
			fileInfo = info
			meta.mimeType = info.MIME
			meta.byteSize = int64(len(data))

		case "questions":
			if haveQuestions {
				fail(ErrBadRequest, "The questions field was provided more than once.")
				return
			}
			data, readErr := io.ReadAll(io.LimitReader(part, maxQuestionsPayloadBytes+1))
			if readErr != nil {
				code, msg := classifyReadError(readErr)
				fail(code, msg)
				return
			}
			if int64(len(data)) > maxQuestionsPayloadBytes {
				fail(ErrInvalidQuestions, "The questions payload is too large (limit 8 MB).")
				return
			}
			haveQuestions = true
			questionsRaw = data

		case "resolution":
			if haveResolution {
				fail(ErrBadRequest, "The resolution field was provided more than once.")
				return
			}
			data, readErr := io.ReadAll(io.LimitReader(part, maxResolutionBytes+1))
			if readErr != nil {
				code, msg := classifyReadError(readErr)
				fail(code, msg)
				return
			}
			if len(data) > maxResolutionBytes {
				fail(ErrInvalidResolution, "resolution is too long.")
				return
			}
			haveResolution = true
			resolution = strings.TrimSpace(string(data))

		default:
			fail(ErrBadRequest, "Unexpected form field. Allowed fields are file, questions, and resolution.")
			return
		}
		_ = part.Close()
	}

	if !haveFile {
		fail(ErrEmptyFile, "No file was provided. Nothing was uploaded.")
		return
	}
	if !haveQuestions {
		fail(ErrInvalidQuestions, "The questions field is required.")
		return
	}
	if err := decisions.ValidateQuestions(questionsRaw); err != nil {
		fail(ErrInvalidQuestions, err.Error())
		return
	}

	// Resolution: omitted means medium for everything except audio, which has
	// no resolution setting at all.
	if fileInfo.Block == media.BlockAudio {
		if resolution != "" {
			fail(ErrInvalidResolution, "Audio files have no resolution setting.")
			return
		}
	} else {
		if resolution == "" {
			resolution = "medium"
		}
		if err := decisions.ValidateResolution(fileInfo.Block, resolution); err != nil {
			fail(ErrInvalidResolution, err.Error())
			return
		}
	}

	result, err := h.decider.Decide(r.Context(), decisions.UpstreamInput{
		BlockType:  fileInfo.Block,
		MimeType:   fileInfo.MIME,
		Resolution: resolution,
		Data:       fileBytes,
	}, json.RawMessage(questionsRaw))
	if err != nil {
		var (
			blocked *decisions.BlockedError
			limited *decisions.RateLimitError
			slow    *decisions.TimeoutError
			upErr   *decisions.UpstreamError
		)
		switch {
		case errors.As(err, &blocked):
			meta.upstreamStatus = http.StatusBadRequest
			fail(ErrBlocked, blocked.Reason)
		case errors.As(err, &limited):
			meta.upstreamStatus = http.StatusTooManyRequests
			if limited.RetryAfter != "" {
				rec.Header().Set("Retry-After", limited.RetryAfter)
			}
			fail(ErrRateLimited, rateLimitedMessage)
		case errors.As(err, &slow):
			fail(ErrUpstreamTimeout, timeoutMessage)
		case errors.As(err, &upErr):
			meta.upstreamStatus = upErr.Status
			if upErr.Status == http.StatusBadRequest {
				// A 400 from Google is our request being invalid, not a gateway
				// fault: an over-window input must not look like an outage.
				fail(ErrUpstreamRejected, rejectedMessage)
				return
			}
			fail(ErrUpstreamError, upstreamMessage)
		default:
			fail(ErrUpstreamError, upstreamMessage)
		}
		return
	}

	meta.upstreamStatus = http.StatusOK
	meta.elapsedMs = result.ElapsedMs
	meta.totalInputTokens = totalInputTokens(result.Usage)
	writeSuccess(rec, decideResponse{Answers: result.Answers, Usage: result.Usage, ElapsedMs: result.ElapsedMs})
}

func writeSuccess(w http.ResponseWriter, body decideResponse) {
	payload, err := json.Marshal(body)
	if err != nil {
		WriteError(w, ErrUpstreamError, upstreamMessage)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(append(payload, '\n'))
}

func totalInputTokens(usage json.RawMessage) int {
	var u struct {
		TotalInputTokens int `json:"total_input_tokens"`
	}
	if json.Unmarshal(usage, &u) != nil {
		return 0
	}
	return u.TotalInputTokens
}

func classifyReadError(err error) (ErrorCode, string) {
	var mbe *http.MaxBytesError
	if errors.As(err, &mbe) {
		return ErrFileTooLarge, bodyLimitMessage
	}
	return ErrEmptyFile, "The request body did not parse as multipart. Nothing was uploaded."
}

func newRequestID() string {
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		return strconv.FormatInt(time.Now().UnixNano(), 16)
	}
	return hex.EncodeToString(b[:])
}
