package decisions

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"time"
)

const (
	// UpstreamTimeout is the 120 second deadline on the Google call.
	UpstreamTimeout = 120 * time.Second
	// maxResponseBytes caps how much of Google's response is read into memory.
	maxResponseBytes = 64 << 20
)

var safetyCodes = map[string]bool{
	"safety":             true,
	"prohibited_content": true,
	"blocklist":          true,
	"image_safety":       true,
	"content_blocked":    true,
}

// BlockedError is returned when Google blocks the input on a safety filter.
// Reason is Google's own code (safety, prohibited_content, ...), nothing else
// from the upstream body.
type BlockedError struct{ Reason string }

func (e *BlockedError) Error() string { return "upstream blocked input: " + e.Reason }

// RateLimitError is a 429 from Google. RetryAfter is the verbatim header when
// Google sent one.
type RateLimitError struct{ RetryAfter string }

func (e *RateLimitError) Error() string { return "upstream rate limited" }

// TimeoutError is the 120 second deadline expiring.
type TimeoutError struct{}

func (e *TimeoutError) Error() string { return "upstream timeout" }

// UpstreamError is a 5xx, an unparseable body, or any other unexpected reply.
// Detail is internal (logged, never echoed to the client).
type UpstreamError struct {
	Status int
	Detail string
}

func (e *UpstreamError) Error() string {
	return fmt.Sprintf("upstream error (status %d): %s", e.Status, e.Detail)
}

// Client calls the Decisions API. One http.Client is created once and reused,
// so connections are pooled and nothing leaks per request.
type Client struct {
	httpClient *http.Client
	baseURL    string
	apiKey     string
}

// NewClient builds the production client pointed at Google.
func NewClient(apiKey string) *Client {
	return NewClientWithBaseURL(apiKey, DefaultBaseURL)
}

// NewClientWithBaseURL is NewClient with a different origin (used by tests and
// local mocks). Production code calls NewClient.
func NewClientWithBaseURL(apiKey, baseURL string) *Client {
	return &Client{
		httpClient: &http.Client{Timeout: UpstreamTimeout},
		baseURL:    strings.TrimRight(baseURL, "/"),
		apiKey:     apiKey,
	}
}

// Decide makes exactly one upstream request: base64-encodes the input file,
// sends the validated questions, enforces the 120 second deadline, and maps
// the reply. No retries happen here or anywhere else.
func (c *Client) Decide(ctx context.Context, in UpstreamInput, questions json.RawMessage) (*Result, error) {
	body, err := json.Marshal(UpstreamRequest{
		Model: Model,
		Input: []InputBlock{{
			Type:       in.BlockType,
			Data:       base64.StdEncoding.EncodeToString(in.Data),
			MimeType:   upstreamMimeType(in.MimeType),
			Resolution: in.Resolution,
		}},
		Questions: questions,
	})
	if err != nil {
		return nil, &UpstreamError{Detail: "could not encode request"}
	}

	callCtx, cancel := context.WithTimeout(ctx, UpstreamTimeout)
	defer cancel()

	req, err := http.NewRequestWithContext(callCtx, http.MethodPost, c.baseURL+DecidePath, bytes.NewReader(body))
	if err != nil {
		return nil, &UpstreamError{Detail: "could not build request"}
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-goog-api-key", c.apiKey)

	start := time.Now()
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, classifyTransportError(err)
	}
	defer resp.Body.Close()

	respBody, readErr := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes+1))
	elapsedMs := time.Since(start).Milliseconds()
	if readErr != nil {
		return nil, classifyTransportError(readErr)
	}
	if len(respBody) > maxResponseBytes {
		return nil, &UpstreamError{Status: resp.StatusCode, Detail: "response body exceeded limit"}
	}
	return parseUpstream(resp, respBody, elapsedMs)
}

// upstreamMimeType adds the RFC 2586 rate/channel parameters that the API
// requires for raw audio/l16 (verified live: bare "audio/l16" returns HTTP 400
// "Rate is required for TYPE_L16 audio"). Raw .l16 files carry no header, so
// the app forwards the 8 kHz mono default; all other types pass through as-is.
func upstreamMimeType(mime string) string {
	if mime == "audio/l16" {
		return "audio/l16; rate=8000; channels=1"
	}
	return mime
}

func classifyTransportError(err error) error {
	if errors.Is(err, context.DeadlineExceeded) {
		return &TimeoutError{}
	}
	var ne net.Error
	if errors.As(err, &ne) && ne.Timeout() {
		return &TimeoutError{}
	}
	if errors.Is(err, context.Canceled) {
		return &UpstreamError{Detail: "request canceled"}
	}
	return &UpstreamError{Detail: "transport failure"}
}

type upstreamEnvelope struct {
	Answers        map[string]json.RawMessage `json:"answers"`
	Usage          json.RawMessage            `json:"usage"`
	PromptFeedback json.RawMessage            `json:"prompt_feedback"`
	Error          json.RawMessage            `json:"error"`
}

func parseUpstream(resp *http.Response, body []byte, elapsedMs int64) (*Result, error) {
	status := resp.StatusCode

	if status == http.StatusTooManyRequests {
		return nil, &RateLimitError{RetryAfter: resp.Header.Get("Retry-After")}
	}

	var env upstreamEnvelope
	parseErr := json.Unmarshal(body, &env)

	if reason, ok := extractSafetyCode(env.Error); ok {
		return nil, &BlockedError{Reason: reason}
	}

	if status != http.StatusOK {
		if status >= 500 {
			return nil, &UpstreamError{Status: status, Detail: "upstream server error"}
		}
		return nil, &UpstreamError{Status: status, Detail: fmt.Sprintf("unexpected status %d", status)}
	}

	if parseErr != nil {
		return nil, &UpstreamError{Status: status, Detail: "response was not valid JSON"}
	}
	if len(env.Answers) == 0 {
		if reason := extractPromptFeedbackReason(env.PromptFeedback); reason != "" {
			return nil, &BlockedError{Reason: reason}
		}
		return nil, &UpstreamError{Status: status, Detail: "response contained no answers"}
	}

	usage := env.Usage
	if len(bytes.TrimSpace(usage)) == 0 {
		usage = json.RawMessage("null")
	}
	return &Result{
		Answers:   env.Answers,
		Usage:     usage,
		ElapsedMs: elapsedMs,
	}, nil
}

// extractSafetyCode reads Google's string error.code and accepts only the five
// documented safety codes. A numeric code is not a safety code.
func extractSafetyCode(raw json.RawMessage) (string, bool) {
	if len(raw) == 0 {
		return "", false
	}
	var e struct {
		Code json.RawMessage `json:"code"`
	}
	if json.Unmarshal(raw, &e) != nil {
		return "", false
	}
	code, ok := decodeString(e.Code)
	if !ok {
		return "", false
	}
	code = strings.ToLower(strings.TrimSpace(code))
	if !safetyCodes[code] {
		return "", false
	}
	return code, true
}

// extractPromptFeedbackReason handles a 200 response with an empty answers map
// and a block reason on prompt_feedback. The exact field name is not in the
// public response reference, so accept the common spellings.
func extractPromptFeedbackReason(raw json.RawMessage) string {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return ""
	}
	var m map[string]any
	if json.Unmarshal(trimmed, &m) == nil {
		for _, k := range []string{"block_reason", "blockReason", "reason"} {
			if v, ok := m[k].(string); ok {
				v = strings.ToLower(strings.TrimSpace(v))
				if v != "" {
					if safetyCodes[v] {
						return v
					}
					return v
				}
			}
		}
	}
	if bytes.Equal(trimmed, []byte("{}")) {
		return ""
	}
	return "blocked"
}
