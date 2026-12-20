package decisions

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestClientDecideSuccessAndWireShape(t *testing.T) {
	var got struct {
		method, path, apiKey, contentType string
		body                              map[string]any
	}
	const usageJSON = `{"total_input_tokens":41280,"input_tokens_by_modality":[{"modality":"image","tokens":38400},{"modality":"text","tokens":2880}],"total_output_tokens":0,"total_tokens":41280}`
	const answersJSON = `{"has_lock_in":{"type":"noul","noul":0.93,"confidence":0.93}}`

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got.method = r.Method
		got.path = r.URL.Path
		got.apiKey = r.Header.Get("x-goog-api-key")
		got.contentType = r.Header.Get("Content-Type")
		raw, _ := io.ReadAll(r.Body)
		if err := json.Unmarshal(raw, &got.body); err != nil {
			t.Errorf("upstream received invalid JSON: %v", err)
		}
		w.Header().Set("Content-Type", "application/json")
		io.WriteString(w, `{"answers":`+answersJSON+`,"usage":`+usageJSON+`}`)
	}))
	defer srv.Close()

	c := NewClientWithBaseURL("test-key-123", srv.URL)
	file := []byte("%PDF-1.4 hello")
	questions := json.RawMessage(`{"has_lock_in":{"type":"noul","instructions":"Does it lock in?"}}`)
	res, err := c.Decide(context.Background(), UpstreamInput{
		BlockType:  "document",
		MimeType:   "application/pdf",
		Resolution: "medium",
		Data:       file,
	}, questions)
	if err != nil {
		t.Fatalf("Decide error: %v", err)
	}

	if got.method != http.MethodPost {
		t.Errorf("method = %q, want POST", got.method)
	}
	if got.path != "/v1beta/decisions" {
		t.Errorf("path = %q, want /v1beta/decisions", got.path)
	}
	if got.apiKey != "test-key-123" {
		t.Errorf("x-goog-api-key = %q", got.apiKey)
	}
	if got.contentType != "application/json" {
		t.Errorf("Content-Type = %q, want application/json", got.contentType)
	}
	if got.body["model"] != "gemini-decision-2" {
		t.Errorf("model = %v, want gemini-decision-2", got.body["model"])
	}

	input, ok := got.body["input"].([]any)
	if !ok || len(input) != 1 {
		t.Fatalf("input = %#v, want one block", got.body["input"])
	}
	block := input[0].(map[string]any)
	if block["type"] != "document" || block["mime_type"] != "application/pdf" || block["resolution"] != "medium" {
		t.Errorf("input block = %#v", block)
	}
	if block["data"] != base64.StdEncoding.EncodeToString(file) {
		t.Errorf("input data is not base64 of the file bytes")
	}
	if _, exists := block["inlineData"]; exists {
		t.Errorf("input block must not use inlineData")
	}
	if _, exists := block["mimeType"]; exists {
		t.Errorf("input block must not use mimeType")
	}
	if !reflect.DeepEqual(got.body["questions"], mustJSONMap(t, questions)) {
		t.Errorf("questions changed in transit: %#v", got.body["questions"])
	}

	if string(res.Answers["has_lock_in"]) != `{"type":"noul","noul":0.93,"confidence":0.93}` {
		t.Errorf("answer raw = %s", res.Answers["has_lock_in"])
	}
	if string(res.Usage) != usageJSON {
		t.Errorf("usage not passed through unchanged: %s", res.Usage)
	}
	if res.ElapsedMs < 0 {
		t.Errorf("elapsed_ms = %d", res.ElapsedMs)
	}
}

func TestClientL16AddsRequiredRateParameters(t *testing.T) {
	var body map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		json.Unmarshal(raw, &body)
		io.WriteString(w, `{"answers":{"q":{"type":"noul","noul":1,"confidence":1}},"usage":{"total_input_tokens":1,"input_tokens_by_modality":[],"total_output_tokens":0}}`)
	}))
	defer srv.Close()
	c := NewClientWithBaseURL("k", srv.URL)
	_, err := c.Decide(context.Background(), UpstreamInput{BlockType: "audio", MimeType: "audio/l16", Data: []byte("raw pcm")}, json.RawMessage(`{"q":{"type":"noul","instructions":"Yes?"}}`))
	if err != nil {
		t.Fatalf("Decide error: %v", err)
	}
	block := body["input"].([]any)[0].(map[string]any)
	if block["mime_type"] != "audio/l16; rate=8000; channels=1" {
		t.Errorf("mime_type = %v", block["mime_type"])
	}
	if _, exists := block["resolution"]; exists {
		t.Errorf("audio block must not carry resolution")
	}
}

func TestClientOmitsResolutionWhenEmpty(t *testing.T) {
	var body map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		json.Unmarshal(raw, &body)
		io.WriteString(w, `{"answers":{"q":{"type":"noul","noul":1,"confidence":1}},"usage":{"total_input_tokens":1,"input_tokens_by_modality":[],"total_output_tokens":0,"total_tokens":1}}`)
	}))
	defer srv.Close()
	c := NewClientWithBaseURL("k", srv.URL)
	_, err := c.Decide(context.Background(), UpstreamInput{BlockType: "audio", MimeType: "audio/wav", Data: []byte("RIFF")}, json.RawMessage(`{"q":{"type":"noul","instructions":"Yes?"}}`))
	if err != nil {
		t.Fatalf("Decide error: %v", err)
	}
	block := body["input"].([]any)[0].(map[string]any)
	if _, exists := block["resolution"]; exists {
		t.Errorf("resolution should be omitted for audio when empty: %#v", block)
	}
}

func TestClientErrorMapping(t *testing.T) {
	cases := []struct {
		name   string
		status int
		header map[string]string
		body   string
		check  func(t *testing.T, err error)
	}{
		{
			name:   "safety block 400",
			status: http.StatusBadRequest,
			body:   `{"error":{"code":"safety","message":"Request blocked due to safety violations (harmful content)."}}`,
			check: func(t *testing.T, err error) {
				var be *BlockedError
				if !errors.As(err, &be) {
					t.Fatalf("err = %T (%v), want *BlockedError", err, err)
				}
				if be.Reason != "safety" {
					t.Errorf("reason = %q, want safety", be.Reason)
				}
			},
		},
		{
			name:   "prohibited content 400",
			status: http.StatusBadRequest,
			body:   `{"error":{"code":"prohibited_content","message":"nope"}}`,
			check: func(t *testing.T, err error) {
				var be *BlockedError
				if !errors.As(err, &be) || be.Reason != "prohibited_content" {
					t.Fatalf("err = %v, want BlockedError(prohibited_content)", err)
				}
			},
		},
		{
			name:   "rate limited 429 keeps Retry-After",
			status: http.StatusTooManyRequests,
			header: map[string]string{"Retry-After": "37"},
			body:   `{"error":{"code":429,"message":"slow down"}}`,
			check: func(t *testing.T, err error) {
				var le *RateLimitError
				if !errors.As(err, &le) {
					t.Fatalf("err = %T (%v), want *RateLimitError", err, err)
				}
				if le.RetryAfter != "37" {
					t.Errorf("RetryAfter = %q, want 37", le.RetryAfter)
				}
			},
		},
		{
			name:   "500 hides upstream body",
			status: http.StatusInternalServerError,
			body:   `{"error":{"code":500,"message":"SUPER_SECRET_UPSTREAM_BODY"}}`,
			check: func(t *testing.T, err error) {
				var ue *UpstreamError
				if !errors.As(err, &ue) {
					t.Fatalf("err = %T (%v), want *UpstreamError", err, err)
				}
				if ue.Status != 500 {
					t.Errorf("status = %d, want 500", ue.Status)
				}
				if strings.Contains(err.Error(), "SUPER_SECRET_UPSTREAM_BODY") {
					t.Errorf("error leaks upstream body: %v", err)
				}
			},
		},
		{
			name:   "401 unauthorized",
			status: http.StatusUnauthorized,
			body:   `{"error":{"code":401,"message":"bad key"}}`,
			check: func(t *testing.T, err error) {
				var ue *UpstreamError
				if !errors.As(err, &ue) || ue.Status != 401 {
					t.Fatalf("err = %v, want UpstreamError(401)", err)
				}
			},
		},
		{
			name:   "200 invalid JSON",
			status: http.StatusOK,
			body:   `not json`,
			check: func(t *testing.T, err error) {
				var ue *UpstreamError
				if !errors.As(err, &ue) {
					t.Fatalf("err = %v, want UpstreamError", err)
				}
			},
		},
		{
			name:   "200 empty answers is never success",
			status: http.StatusOK,
			body:   `{"answers":{}}`,
			check: func(t *testing.T, err error) {
				var ue *UpstreamError
				if !errors.As(err, &ue) {
					t.Fatalf("err = %v, want UpstreamError", err)
				}
			},
		},
		{
			name:   "200 prompt_feedback block reason",
			status: http.StatusOK,
			body:   `{"answers":{},"prompt_feedback":{"block_reason":"image_safety"}}`,
			check: func(t *testing.T, err error) {
				var be *BlockedError
				if !errors.As(err, &be) || be.Reason != "image_safety" {
					t.Fatalf("err = %v, want BlockedError(image_safety)", err)
				}
			},
		},
		{
			name:   "200 null answers with feedback",
			status: http.StatusOK,
			body:   `{"answers":null,"prompt_feedback":{"block_reason":"blocklist"}}`,
			check: func(t *testing.T, err error) {
				var be *BlockedError
				if !errors.As(err, &be) || be.Reason != "blocklist" {
					t.Fatalf("err = %v, want BlockedError(blocklist)", err)
				}
			},
		},
		{
			name:   "404 is upstream error",
			status: http.StatusNotFound,
			body:   `{"error":{"code":404,"message":"model not found"}}`,
			check: func(t *testing.T, err error) {
				var ue *UpstreamError
				if !errors.As(err, &ue) || ue.Status != 404 {
					t.Fatalf("err = %v, want UpstreamError(404)", err)
				}
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				for k, v := range tc.header {
					w.Header().Set(k, v)
				}
				w.WriteHeader(tc.status)
				io.WriteString(w, tc.body)
			}))
			defer srv.Close()
			c := NewClientWithBaseURL("k", srv.URL)
			_, err := c.Decide(context.Background(), UpstreamInput{BlockType: "image", MimeType: "image/png", Data: []byte("x")}, json.RawMessage(`{"q":{"type":"noul","instructions":"Yes?"}}`))
			if err == nil {
				t.Fatal("expected an error")
			}
			tc.check(t, err)
			if tc.status == http.StatusBadRequest && strings.Contains(err.Error(), "harmful content") {
				t.Errorf("blocked error leaks Google message: %v", err)
			}
		})
	}
}

func TestClientTimeout(t *testing.T) {
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-release:
		case <-r.Context().Done():
		case <-time.After(300 * time.Millisecond):
		}
	}))
	defer func() {
		close(release)
		srv.Close()
	}()
	c := NewClientWithBaseURL("k", srv.URL)
	c.httpClient.Timeout = 30 * time.Millisecond
	_, err := c.Decide(context.Background(), UpstreamInput{BlockType: "image", MimeType: "image/png", Data: []byte("x")}, json.RawMessage(`{"q":{"type":"noul","instructions":"Yes?"}}`))
	var te *TimeoutError
	if !errors.As(err, &te) {
		t.Fatalf("err = %T (%v), want *TimeoutError", err, err)
	}
}

func TestClientTransportError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	url := srv.URL
	srv.Close()
	c := NewClientWithBaseURL("k", url)
	_, err := c.Decide(context.Background(), UpstreamInput{BlockType: "image", MimeType: "image/png", Data: []byte("x")}, json.RawMessage(`{"q":{"type":"noul","instructions":"Yes?"}}`))
	var ue *UpstreamError
	if !errors.As(err, &ue) {
		t.Fatalf("err = %T (%v), want *UpstreamError", err, err)
	}
}

func mustJSONMap(t *testing.T, raw json.RawMessage) map[string]any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		t.Fatalf("bad json: %v", err)
	}
	return m
}
