package api_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/textproto"
	"strings"
	"sync/atomic"
	"testing"

	"decisions-checklist/internal/api"
	"decisions-checklist/internal/decisions"
)

const validQuestionsJSON = `{
  "has_lock_in": {
    "type": "noul",
    "instructions": "Does this agreement lock the tenant in for a fixed minimum term before they can end it?",
    "criteria": {
      "true_description": "A minimum term, lock-in period or fixed notice window that stops the tenant leaving early.",
      "false_description": "The tenant can end the agreement at any time on ordinary notice."
    }
  },
  "notice_period": {
    "type": "choice",
    "instructions": "How much notice must the tenant give to end this agreement?",
    "criteria": {
      "none": "No notice period is stated.",
      "under_30_days": "Less than 30 days.",
      "thirty_to_sixty_days": "30 to 60 days.",
      "over_sixty_days": "More than 60 days.",
      "unclear": "The agreement does not say, or contradicts itself."
    }
  },
  "termination_risk": {
    "type": "score",
    "instructions": "How unfavourable are the termination terms for the tenant?",
    "criteria": [
      "Neutral or favourable: the tenant can leave on ordinary notice.",
      "Mild: a short notice period or a small fee.",
      "Moderate: notice over 60 days, or a fee of about one month's rent.",
      "Severe: forfeits the deposit or owes rent for the remaining term."
    ]
  }
}`

const successAnswersJSON = `{"has_lock_in":{"type":"noul","noul":0.93,"confidence":0.93},"notice_period":{"type":"choice","choice":"thirty_to_sixty_days","probabilities":{"none":0.01,"over_sixty_days":0.06,"thirty_to_sixty_days":0.88,"unclear":0.03,"under_30_days":0.02},"confidence":0.88},"termination_risk":{"type":"score","score":2.41,"legend":{"0":"Neutral","1":"Mild","2":"Moderate","3":"Severe"},"probabilities":{"0":0.02,"1":0.08,"2":0.37,"3":0.53},"confidence":0.71}}`

const successUsageJSON = `{"total_input_tokens":41280,"input_tokens_by_modality":[{"modality":"image","tokens":38400},{"modality":"text","tokens":2880}],"total_output_tokens":0,"total_tokens":41280}`

const successBody = `{"answers":` + successAnswersJSON + `,"usage":` + successUsageJSON + `}`

type uploadSpec struct {
	filename      string
	partType      string
	fileBytes     []byte
	omitFile      bool
	questions     *string
	omitQuestions bool
	resolution    *string
}

func buildMultipart(t *testing.T, u uploadSpec) (io.Reader, string) {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	if !u.omitFile {
		h := make(textproto.MIMEHeader)
		h.Set("Content-Disposition", fmt.Sprintf(`form-data; name="file"; filename="%s"`, u.filename))
		h.Set("Content-Type", u.partType)
		pw, err := mw.CreatePart(h)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := pw.Write(u.fileBytes); err != nil {
			t.Fatal(err)
		}
	}
	if !u.omitQuestions {
		q := validQuestionsJSON
		if u.questions != nil {
			q = *u.questions
		}
		if err := mw.WriteField("questions", q); err != nil {
			t.Fatal(err)
		}
	}
	if u.resolution != nil {
		if err := mw.WriteField("resolution", *u.resolution); err != nil {
			t.Fatal(err)
		}
	}
	if err := mw.Close(); err != nil {
		t.Fatal(err)
	}
	return &buf, mw.FormDataContentType()
}

func defaultPDF() uploadSpec {
	return uploadSpec{
		filename:  "lease.pdf",
		partType:  "application/pdf",
		fileBytes: []byte("%PDF-1.4 sample lease content"),
	}
}

type loggedCall struct {
	Error struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	} `json:"error"`
}

func doDecide(t *testing.T, h http.Handler, u uploadSpec) (*httptest.ResponseRecorder, loggedCall) {
	t.Helper()
	body, ct := buildMultipart(t, u)
	req := httptest.NewRequest(http.MethodPost, "/api/decide", body)
	req.Header.Set("Content-Type", ct)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		var out loggedCall
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatalf("error response is not the {error:{code,message}} shape: %q", rec.Body.String())
		}
		return rec, out
	}
	return rec, loggedCall{}
}

func quietLogger() *slog.Logger {
	return slog.New(slog.NewJSONHandler(io.Discard, nil))
}

// fakeGoogle starts a fake upstream and counts calls.
func fakeGoogle(t *testing.T, status int, headers map[string]string, body string, capture *capturedUpstream) (*httptest.Server, *int32) {
	t.Helper()
	var calls int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&calls, 1)
		if capture != nil {
			raw, _ := io.ReadAll(r.Body)
			capture.rawBody = raw
			capture.apiKey = r.Header.Get("x-goog-api-key")
			capture.path = r.URL.Path
			var m map[string]any
			_ = json.Unmarshal(raw, &m)
			capture.parsed = m
		}
		for k, v := range headers {
			w.Header().Set(k, v)
		}
		w.WriteHeader(status)
		io.WriteString(w, body)
	}))
	t.Cleanup(srv.Close)
	return srv, &calls
}

type capturedUpstream struct {
	rawBody []byte
	apiKey  string
	path    string
	parsed  map[string]any
}

func handlerFor(srv *httptest.Server, logger *slog.Logger) http.Handler {
	if logger == nil {
		logger = quietLogger()
	}
	return api.NewHandler(decisions.NewClientWithBaseURL("test-key-123", srv.URL), logger)
}

func TestHandlerSuccessPassesThroughAndKeepsWireShape(t *testing.T) {
	var cap capturedUpstream
	up, calls := fakeGoogle(t, http.StatusOK, nil, successBody, &cap)
	h := handlerFor(up, nil)

	u := defaultPDF()
	rec, _ := doDecide(t, h, u)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("Cache-Control = %q", rec.Header().Get("Cache-Control"))
	}
	if rec.Header().Get("X-Request-Id") == "" {
		t.Errorf("missing X-Request-Id")
	}
	if atomic.LoadInt32(calls) != 1 {
		t.Errorf("upstream calls = %d, want 1", *calls)
	}

	var resp struct {
		Answers   map[string]json.RawMessage `json:"answers"`
		Usage     json.RawMessage            `json:"usage"`
		ElapsedMs *int64                     `json:"elapsed_ms"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("bad response JSON: %v", err)
	}
	if resp.ElapsedMs == nil || *resp.ElapsedMs < 0 {
		t.Errorf("elapsed_ms missing or negative: %v", resp.ElapsedMs)
	}
	if len(resp.Answers) != 3 {
		t.Fatalf("answers count = %d, want 3", len(resp.Answers))
	}
	if string(resp.Answers["termination_risk"]) != `{"type":"score","score":2.41,"legend":{"0":"Neutral","1":"Mild","2":"Moderate","3":"Severe"},"probabilities":{"0":0.02,"1":0.08,"2":0.37,"3":0.53},"confidence":0.71}` {
		t.Errorf("score answer was reshaped: %s", resp.Answers["termination_risk"])
	}
	if string(resp.Answers["notice_period"]) != `{"type":"choice","choice":"thirty_to_sixty_days","probabilities":{"none":0.01,"over_sixty_days":0.06,"thirty_to_sixty_days":0.88,"unclear":0.03,"under_30_days":0.02},"confidence":0.88}` {
		t.Errorf("choice answer was reshaped: %s", resp.Answers["notice_period"])
	}
	if string(resp.Usage) != successUsageJSON {
		t.Errorf("usage was reshaped: %s", resp.Usage)
	}

	// Upstream request shape.
	if cap.apiKey != "test-key-123" || cap.path != "/v1beta/decisions" {
		t.Errorf("upstream auth/path = %q %q", cap.apiKey, cap.path)
	}
	if cap.parsed["model"] != "gemini-decision-2" {
		t.Errorf("model = %v", cap.parsed["model"])
	}
	block := cap.parsed["input"].([]any)[0].(map[string]any)
	if block["type"] != "document" || block["mime_type"] != "application/pdf" || block["resolution"] != "medium" {
		t.Errorf("input block = %#v", block)
	}
	if block["data"] != base64.StdEncoding.EncodeToString(u.fileBytes) {
		t.Errorf("file data not base64-encoded")
	}
	var sent, gotQ any
	json.Unmarshal([]byte(validQuestionsJSON), &sent)
	gotQ = cap.parsed["questions"]
	if fmt.Sprint(sent) != fmt.Sprint(gotQ) {
		t.Errorf("questions changed in transit")
	}
}

func TestHandlerUnsupportedTypeIsRejectedBeforeUpstream(t *testing.T) {
	cases := []struct {
		name string
		u    uploadSpec
		want string
	}{
		{
			name: "curl style docx",
			u: uploadSpec{
				filename:  "x.docx",
				partType:  "application/octet-stream",
				fileBytes: []byte("PK fake docx"),
			},
			want: "not supported",
		},
		{
			name: "mkv is not allowed",
			u: uploadSpec{
				filename:  "clip.mkv",
				partType:  "video/x-matroska",
				fileBytes: []byte("fake mkv"),
			},
			want: "not supported",
		},
		{
			name: "declared type contradicts extension",
			u: uploadSpec{
				filename:  "lease.docx",
				partType:  "application/pdf",
				fileBytes: []byte("%PDF-1.4 actually docx"),
			},
			want: "does not match",
		},
		{
			name: "octet-stream with pdf extension",
			u: uploadSpec{
				filename:  "lease.pdf",
				partType:  "application/octet-stream",
				fileBytes: []byte("%PDF-1.4"),
			},
			want: "not supported",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			up, calls := fakeGoogle(t, http.StatusOK, nil, successBody, nil)
			h := handlerFor(up, nil)
			rec, out := doDecide(t, h, tc.u)
			if rec.Code != http.StatusUnsupportedMediaType {
				t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
			}
			if out.Error.Code != "unsupported_media_type" {
				t.Errorf("code = %q", out.Error.Code)
			}
			if !strings.Contains(out.Error.Message, tc.want) {
				t.Errorf("message %q does not contain %q", out.Error.Message, tc.want)
			}
			if rec.Header().Get("Cache-Control") != "no-store" {
				t.Errorf("Cache-Control = %q", rec.Header().Get("Cache-Control"))
			}
			if atomic.LoadInt32(calls) != 0 {
				t.Errorf("upstream called %d times, want 0", *calls)
			}
		})
	}
}

func TestHandlerOversizedPDFReturns413WithSizes(t *testing.T) {
	up, calls := fakeGoogle(t, http.StatusOK, nil, successBody, nil)
	h := handlerFor(up, nil)
	u := uploadSpec{
		filename:  "big.pdf",
		partType:  "application/pdf",
		fileBytes: make([]byte, 61_400_000),
	}
	rec, out := doDecide(t, h, u)
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if out.Error.Code != "file_too_large" {
		t.Errorf("code = %q, want file_too_large", out.Error.Code)
	}
	want := "This PDF is 61.4 MB. The limit for a PDF is 50 MB.\n\nSplit it into two PDFs and run each one separately. Nothing was uploaded."
	if out.Error.Message != want {
		t.Errorf("message =\n%q\nwant\n%q", out.Error.Message, want)
	}
	if atomic.LoadInt32(calls) != 0 {
		t.Errorf("upstream called, want 0")
	}
}

func TestHandlerEmptyAndMalformedBodies(t *testing.T) {
	up, calls := fakeGoogle(t, http.StatusOK, nil, successBody, nil)
	h := handlerFor(up, nil)

	t.Run("zero byte file", func(t *testing.T) {
		u := uploadSpec{filename: "empty.pdf", partType: "application/pdf", fileBytes: []byte{}}
		rec, out := doDecide(t, h, u)
		if rec.Code != http.StatusUnprocessableEntity || out.Error.Code != "empty_file" {
			t.Fatalf("got %d %q %q", rec.Code, out.Error.Code, out.Error.Message)
		}
	})
	t.Run("missing file part", func(t *testing.T) {
		u := uploadSpec{omitFile: true}
		rec, out := doDecide(t, h, u)
		if rec.Code != http.StatusUnprocessableEntity || out.Error.Code != "empty_file" {
			t.Fatalf("got %d %q %q", rec.Code, out.Error.Code, out.Error.Message)
		}
	})
	t.Run("not multipart", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/api/decide", strings.NewReader(`{"questions":{}}`))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		var out loggedCall
		json.Unmarshal(rec.Body.Bytes(), &out)
		if rec.Code != http.StatusUnprocessableEntity || out.Error.Code != "empty_file" {
			t.Fatalf("got %d %q %q", rec.Code, out.Error.Code, out.Error.Message)
		}
	})
	t.Run("malformed multipart", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/api/decide", strings.NewReader("garbage not multipart"))
		req.Header.Set("Content-Type", "multipart/form-data; boundary=xyz")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		var out loggedCall
		json.Unmarshal(rec.Body.Bytes(), &out)
		if rec.Code != http.StatusUnprocessableEntity || out.Error.Code != "empty_file" {
			t.Fatalf("got %d %q %q", rec.Code, out.Error.Code, out.Error.Message)
		}
	})
	if atomic.LoadInt32(calls) != 0 {
		t.Errorf("upstream called for invalid requests")
	}
}

func TestHandlerInvalidQuestionsNeverReachUpstream(t *testing.T) {
	cases := []struct {
		name string
		u    uploadSpec
		want string
	}{
		{
			name: "choice with one option",
			u: uploadSpec{
				filename:  "lease.pdf",
				partType:  "application/pdf",
				fileBytes: []byte("%PDF-1.4"),
				questions: strPtr(`{"pick_one":{"type":"choice","instructions":"Pick one","criteria":{"only":"Only option"}}}`),
			},
			want: "between 2 and 255 options",
		},
		{
			name: "empty questions object",
			u: uploadSpec{
				filename:  "lease.pdf",
				partType:  "application/pdf",
				fileBytes: []byte("%PDF-1.4"),
				questions: strPtr(`{}`),
			},
			want: "between 1 and 1000",
		},
		{
			name: "missing questions field",
			u: uploadSpec{
				filename:      "lease.pdf",
				partType:      "application/pdf",
				fileBytes:     []byte("%PDF-1.4"),
				omitQuestions: true,
			},
			want: "questions field is required",
		},
		{
			name: "invalid json",
			u: uploadSpec{
				filename:  "lease.pdf",
				partType:  "application/pdf",
				fileBytes: []byte("%PDF-1.4"),
				questions: strPtr(`{"q":`),
			},
			want: "JSON object",
		},
		{
			name: "empty instruction",
			u: uploadSpec{
				filename:  "lease.pdf",
				partType:  "application/pdf",
				fileBytes: []byte("%PDF-1.4"),
				questions: strPtr(`{"q":{"type":"noul","instructions":"  "}}`),
			},
			want: "instructions",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			up, calls := fakeGoogle(t, http.StatusOK, nil, successBody, nil)
			h := handlerFor(up, nil)
			rec, out := doDecide(t, h, tc.u)
			if rec.Code != http.StatusBadRequest || out.Error.Code != "invalid_questions" {
				t.Fatalf("got %d %q %q", rec.Code, out.Error.Code, out.Error.Message)
			}
			if !strings.Contains(out.Error.Message, tc.want) {
				t.Errorf("message %q does not contain %q", out.Error.Message, tc.want)
			}
			if atomic.LoadInt32(calls) != 0 {
				t.Errorf("upstream called %d times, want 0", *calls)
			}
		})
	}
}

func TestHandlerResolutionRules(t *testing.T) {
	t.Run("video ultra_high rejected", func(t *testing.T) {
		up, calls := fakeGoogle(t, http.StatusOK, nil, successBody, nil)
		h := handlerFor(up, nil)
		u := uploadSpec{filename: "clip.mp4", partType: "video/mp4", fileBytes: []byte("fake mp4"), resolution: strPtr("ultra_high")}
		rec, out := doDecide(t, h, u)
		if rec.Code != http.StatusBadRequest || out.Error.Code != "invalid_resolution" {
			t.Fatalf("got %d %q %q", rec.Code, out.Error.Code, out.Error.Message)
		}
		if !strings.Contains(out.Error.Message, "not supported for video") {
			t.Errorf("message = %q", out.Error.Message)
		}
		if atomic.LoadInt32(calls) != 0 {
			t.Errorf("upstream called")
		}
	})
	t.Run("image ultra_high allowed", func(t *testing.T) {
		var cap capturedUpstream
		up, _ := fakeGoogle(t, http.StatusOK, nil, successBody, &cap)
		h := handlerFor(up, nil)
		u := uploadSpec{filename: "photo.png", partType: "image/png", fileBytes: []byte("fake png"), resolution: strPtr("ultra_high")}
		rec, _ := doDecide(t, h, u)
		if rec.Code != http.StatusOK {
			t.Fatalf("got %d %s", rec.Code, rec.Body.String())
		}
		block := cap.parsed["input"].([]any)[0].(map[string]any)
		if block["resolution"] != "ultra_high" || block["type"] != "image" {
			t.Errorf("block = %#v", block)
		}
	})
	t.Run("audio rejects any resolution", func(t *testing.T) {
		up, calls := fakeGoogle(t, http.StatusOK, nil, successBody, nil)
		h := handlerFor(up, nil)
		u := uploadSpec{filename: "memo.wav", partType: "audio/wav", fileBytes: []byte("RIFF"), resolution: strPtr("low")}
		rec, out := doDecide(t, h, u)
		if rec.Code != http.StatusBadRequest || out.Error.Code != "invalid_resolution" {
			t.Fatalf("got %d %q %q", rec.Code, out.Error.Code, out.Error.Message)
		}
		if atomic.LoadInt32(calls) != 0 {
			t.Errorf("upstream called")
		}
	})
	t.Run("audio omits resolution upstream", func(t *testing.T) {
		var cap capturedUpstream
		up, _ := fakeGoogle(t, http.StatusOK, nil, successBody, &cap)
		h := handlerFor(up, nil)
		u := uploadSpec{filename: "memo.wav", partType: "audio/wav", fileBytes: []byte("RIFF")}
		rec, _ := doDecide(t, h, u)
		if rec.Code != http.StatusOK {
			t.Fatalf("got %d %s", rec.Code, rec.Body.String())
		}
		block := cap.parsed["input"].([]any)[0].(map[string]any)
		if _, exists := block["resolution"]; exists {
			t.Errorf("audio block must not carry resolution: %#v", block)
		}
	})
}

func TestHandlerResolutionHighVideoAndLowPDFAreForwarded(t *testing.T) {
	t.Run("video high", func(t *testing.T) {
		var cap capturedUpstream
		up, _ := fakeGoogle(t, http.StatusOK, nil, successBody, &cap)
		h := handlerFor(up, nil)
		u := uploadSpec{filename: "clip.mp4", partType: "video/mp4", fileBytes: []byte("fake mp4"), resolution: strPtr("high")}
		rec, _ := doDecide(t, h, u)
		if rec.Code != http.StatusOK {
			t.Fatalf("got %d %s", rec.Code, rec.Body.String())
		}
		block := cap.parsed["input"].([]any)[0].(map[string]any)
		if block["type"] != "video" || block["mime_type"] != "video/mp4" || block["resolution"] != "high" {
			t.Errorf("block = %#v", block)
		}
	})
	t.Run("pdf low", func(t *testing.T) {
		var cap capturedUpstream
		up, _ := fakeGoogle(t, http.StatusOK, nil, successBody, &cap)
		h := handlerFor(up, nil)
		u := defaultPDF()
		u.resolution = strPtr("low")
		rec, _ := doDecide(t, h, u)
		if rec.Code != http.StatusOK {
			t.Fatalf("got %d %s", rec.Code, rec.Body.String())
		}
		block := cap.parsed["input"].([]any)[0].(map[string]any)
		if block["type"] != "document" || block["resolution"] != "low" {
			t.Errorf("block = %#v", block)
		}
	})
}

func TestHandlerUpstreamErrorMapping(t *testing.T) {
	cases := []struct {
		name       string
		status     int
		headers    map[string]string
		body       string
		wantStatus int
		wantCode   string
		wantMsg    string
		forbidBody string
	}{
		{
			name:       "429 rate limited with Retry-After",
			status:     http.StatusTooManyRequests,
			headers:    map[string]string{"Retry-After": "37"},
			body:       `{"error":{"code":429,"message":"quota"}}`,
			wantStatus: http.StatusTooManyRequests,
			wantCode:   "rate_limited",
			wantMsg:    "50,000 tokens a minute",
		},
		{
			name:       "safety block",
			status:     http.StatusBadRequest,
			body:       `{"error":{"code":"safety","message":"Request blocked due to safety violations (harmful content)."}}`,
			wantStatus: http.StatusBadRequest,
			wantCode:   "blocked",
			wantMsg:    "safety",
			forbidBody: "harmful content",
		},
		{
			name:       "400 non-safety upstream is upstream_rejected, not a gateway error",
			status:     http.StatusBadRequest,
			body:       `{"error":{"code":"invalid_request","message":"REQUEST_TOO_LARGE_SECRET exceeds the token window"}}`,
			wantStatus: http.StatusBadRequest,
			wantCode:   "upstream_rejected",
			wantMsg:    "Google rejected the request",
			forbidBody: "REQUEST_TOO_LARGE_SECRET",
		},
		{
			name:       "500 upstream body not echoed",
			status:     http.StatusInternalServerError,
			body:       `{"error":{"message":"SUPER_SECRET_UPSTREAM_BODY"}}`,
			wantStatus: http.StatusBadGateway,
			wantCode:   "upstream_error",
			wantMsg:    "unexpected response",
			forbidBody: "SUPER_SECRET_UPSTREAM_BODY",
		},
		{
			name:       "200 malformed body",
			status:     http.StatusOK,
			body:       `not json at all`,
			wantStatus: http.StatusBadGateway,
			wantCode:   "upstream_error",
			wantMsg:    "unexpected response",
			forbidBody: "not json at all",
		},
		{
			name:       "200 empty answers with prompt_feedback",
			status:     http.StatusOK,
			body:       `{"answers":{},"prompt_feedback":{"block_reason":"blocklist"}}`,
			wantStatus: http.StatusBadRequest,
			wantCode:   "blocked",
			wantMsg:    "blocklist",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			up, calls := fakeGoogle(t, tc.status, tc.headers, tc.body, nil)
			h := handlerFor(up, nil)
			rec, out := doDecide(t, h, defaultPDF())
			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d, body = %s", rec.Code, tc.wantStatus, rec.Body.String())
			}
			if out.Error.Code != tc.wantCode {
				t.Errorf("code = %q, want %q", out.Error.Code, tc.wantCode)
			}
			if !strings.Contains(out.Error.Message, tc.wantMsg) {
				t.Errorf("message = %q, want substring %q", out.Error.Message, tc.wantMsg)
			}
			if tc.forbidBody != "" && strings.Contains(rec.Body.String(), tc.forbidBody) {
				t.Errorf("response echoes upstream body")
			}
			if got := rec.Header().Get("Retry-After"); tc.name == "429 rate limited with Retry-After" && got != "37" {
				t.Errorf("Retry-After = %q, want 37", got)
			}
			if rec.Header().Get("Cache-Control") != "no-store" {
				t.Errorf("Cache-Control = %q", rec.Header().Get("Cache-Control"))
			}
			if atomic.LoadInt32(calls) != 1 {
				t.Errorf("upstream calls = %d, want 1", *calls)
			}
		})
	}
}

type stubDecider struct {
	res *decisions.Result
	err error
}

func (s stubDecider) Decide(ctx context.Context, in decisions.UpstreamInput, questions json.RawMessage) (*decisions.Result, error) {
	return s.res, s.err
}

func TestHandlerDeciderErrorClasses(t *testing.T) {
	cases := []struct {
		name       string
		err        error
		wantStatus int
		wantCode   string
		wantMsg    string
	}{
		{"timeout", &decisions.TimeoutError{}, http.StatusGatewayTimeout, "upstream_timeout", "within two minutes"},
		{"blocked", &decisions.BlockedError{Reason: "prohibited_content"}, http.StatusBadRequest, "blocked", "prohibited_content"},
		{"rate limited without header", &decisions.RateLimitError{}, http.StatusTooManyRequests, "rate_limited", "50,000 tokens a minute"},
		{"upstream", &decisions.UpstreamError{Status: 503, Detail: "x"}, http.StatusBadGateway, "upstream_error", "unexpected response"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h := api.NewHandler(stubDecider{err: tc.err}, quietLogger())
			rec, out := doDecide(t, h, defaultPDF())
			if rec.Code != tc.wantStatus || out.Error.Code != tc.wantCode {
				t.Fatalf("got %d %q, want %d %q", rec.Code, out.Error.Code, tc.wantStatus, tc.wantCode)
			}
			if !strings.Contains(out.Error.Message, tc.wantMsg) {
				t.Errorf("message %q missing %q", out.Error.Message, tc.wantMsg)
			}
		})
	}
}

func TestHandlerMethodAndRouteErrors(t *testing.T) {
	h := api.NewHandler(stubDecider{err: &decisions.TimeoutError{}}, quietLogger())

	req := httptest.NewRequest(http.MethodGet, "/api/decide", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	var out loggedCall
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("unwrap error: %v", err)
	}
	if rec.Code != http.StatusMethodNotAllowed || out.Error.Code != "method_not_allowed" {
		t.Fatalf("got %d %q", rec.Code, out.Error.Code)
	}
	if rec.Header().Get("Allow") != http.MethodPost {
		t.Errorf("Allow = %q", rec.Header().Get("Allow"))
	}
}

func TestHandlerLogsMetadataOnly(t *testing.T) {
	var logBuf bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&logBuf, nil))

	var cap capturedUpstream
	up, _ := fakeGoogle(t, http.StatusOK, nil, successBody, &cap)
	h := handlerFor(up, logger)

	const secretFile = "CONFIDENTIAL_FILE_TEXT_XYZ"
	const secretQuestion = "SECRET_QUESTION_INSTRUCTION_XYZ"
	u := uploadSpec{
		filename:  "confidential-name.pdf",
		partType:  "application/pdf",
		fileBytes: []byte("%PDF-1.4 " + secretFile),
		questions: strPtr(`{"q":{"type":"noul","instructions":"` + secretQuestion + `"}}`),
	}
	rec, _ := doDecide(t, h, u)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}

	logs := logBuf.String()
	var entry map[string]any
	if err := json.Unmarshal([]byte(strings.TrimSpace(logs)), &entry); err != nil {
		t.Fatalf("log line is not JSON: %v\n%s", err, logs)
	}
	if entry["byte_size"].(float64) != float64(len(u.fileBytes)) {
		t.Errorf("byte_size = %v, want %d", entry["byte_size"], len(u.fileBytes))
	}
	if entry["mime_type"] != "application/pdf" {
		t.Errorf("mime_type = %v", entry["mime_type"])
	}
	if entry["total_input_tokens"].(float64) != 41280 {
		t.Errorf("total_input_tokens = %v", entry["total_input_tokens"])
	}
	if _, ok := entry["elapsed_ms"]; !ok {
		t.Errorf("elapsed_ms missing from log")
	}
	if _, ok := entry["request_id"]; !ok {
		t.Errorf("request_id missing from log")
	}
	for _, forbidden := range []string{secretFile, secretQuestion, "confidential-name.pdf", "test-key-123", "thirty_to_sixty_days"} {
		if strings.Contains(logs, forbidden) {
			t.Errorf("logs contain forbidden content %q:\n%s", forbidden, logs)
		}
	}
}

func strPtr(s string) *string { return &s }
