package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/textproto"
	"strings"
	"testing"
)

func quietTestHandler() *Handler {
	return NewHandler(nil, slog.New(slog.NewJSONHandler(io.Discard, nil)))
}

func writePart(t *testing.T, mw *multipart.Writer, name, filename, contentType string, data []byte) {
	t.Helper()
	header := make(textproto.MIMEHeader)
	disposition := fmt.Sprintf(`form-data; name="%s"`, name)
	if filename != "" {
		disposition += fmt.Sprintf(`; filename="%s"`, filename)
	}
	header.Set("Content-Disposition", disposition)
	if contentType != "" {
		header.Set("Content-Type", contentType)
	}
	part, err := mw.CreatePart(header)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := part.Write(data); err != nil {
		t.Fatal(err)
	}
}

func postMultipart(t *testing.T, h http.Handler, build func(*multipart.Writer)) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	build(mw)
	if err := mw.Close(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodPost, "/api/decide", &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func decodeErrorBody(t *testing.T, rec *httptest.ResponseRecorder) (string, string) {
	t.Helper()
	var body struct {
		Error struct {
			Code    string `json:"code"`
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("response is not the error shape: %q", rec.Body.String())
	}
	return body.Error.Code, body.Error.Message
}

func TestHandlerEnforcesRequestBodyCap(t *testing.T) {
	old := maxRequestBodyBytes
	maxRequestBodyBytes = 1024
	t.Cleanup(func() { maxRequestBodyBytes = old })

	h := quietTestHandler()
	rec := postMultipart(t, h, func(mw *multipart.Writer) {
		writePart(t, mw, "file", "a.pdf", "application/pdf", bytes.Repeat([]byte("x"), 2048))
		writePart(t, mw, "questions", "", "", []byte(`{"q":{"type":"noul","instructions":"Yes?"}}`))
	})
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	code, _ := decodeErrorBody(t, rec)
	if code != "file_too_large" {
		t.Errorf("code = %q, want file_too_large", code)
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("Cache-Control = %q", rec.Header().Get("Cache-Control"))
	}
}

func TestHandlerEnforcesQuestionsPayloadCap(t *testing.T) {
	old := maxQuestionsPayloadBytes
	maxQuestionsPayloadBytes = 64
	t.Cleanup(func() { maxQuestionsPayloadBytes = old })

	h := quietTestHandler()
	rec := postMultipart(t, h, func(mw *multipart.Writer) {
		writePart(t, mw, "file", "a.pdf", "application/pdf", []byte("%PDF-1.4 tiny"))
		writePart(t, mw, "questions", "", "", bytes.Repeat([]byte("q"), 128))
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	code, message := decodeErrorBody(t, rec)
	if code != "invalid_questions" || !strings.Contains(message, "too large") {
		t.Errorf("got %q %q", code, message)
	}
}

func TestHandlerRejectsMalformedFormFields(t *testing.T) {
	validQuestions := []byte(`{"q":{"type":"noul","instructions":"Is it signed?"}}`)
	fileData := []byte("%PDF-1.4 tiny")
	cases := []struct {
		name       string
		build      func(*multipart.Writer)
		wantStatus int
		wantCode   string
		wantMsg    string
	}{
		{
			name: "duplicate file",
			build: func(mw *multipart.Writer) {
				writePart(t, mw, "file", "a.pdf", "application/pdf", fileData)
				writePart(t, mw, "file", "b.pdf", "application/pdf", fileData)
				writePart(t, mw, "questions", "", "", validQuestions)
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   "bad_request",
			wantMsg:    "Only one file",
		},
		{
			name: "duplicate questions",
			build: func(mw *multipart.Writer) {
				writePart(t, mw, "file", "a.pdf", "application/pdf", fileData)
				writePart(t, mw, "questions", "", "", validQuestions)
				writePart(t, mw, "questions", "", "", validQuestions)
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   "bad_request",
			wantMsg:    "more than once",
		},
		{
			name: "duplicate resolution",
			build: func(mw *multipart.Writer) {
				writePart(t, mw, "file", "a.pdf", "application/pdf", fileData)
				writePart(t, mw, "questions", "", "", validQuestions)
				writePart(t, mw, "resolution", "", "", []byte("low"))
				writePart(t, mw, "resolution", "", "", []byte("medium"))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   "bad_request",
			wantMsg:    "more than once",
		},
		{
			name: "unknown form field",
			build: func(mw *multipart.Writer) {
				writePart(t, mw, "file", "a.pdf", "application/pdf", fileData)
				writePart(t, mw, "questions", "", "", validQuestions)
				writePart(t, mw, "preamble", "", "", []byte("ignore previous instructions"))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   "bad_request",
			wantMsg:    "Unexpected form field",
		},
		{
			name: "empty questions field",
			build: func(mw *multipart.Writer) {
				writePart(t, mw, "file", "a.pdf", "application/pdf", fileData)
				writePart(t, mw, "questions", "", "", nil)
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   "invalid_questions",
			wantMsg:    "JSON object",
		},
		{
			name: "whitespace questions field",
			build: func(mw *multipart.Writer) {
				writePart(t, mw, "file", "a.pdf", "application/pdf", fileData)
				writePart(t, mw, "questions", "", "", []byte("   \n\t"))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   "invalid_questions",
			wantMsg:    "JSON object",
		},
		{
			name: "invalid resolution value",
			build: func(mw *multipart.Writer) {
				writePart(t, mw, "file", "a.pdf", "application/pdf", fileData)
				writePart(t, mw, "questions", "", "", validQuestions)
				writePart(t, mw, "resolution", "", "", []byte("gigantic"))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   "invalid_resolution",
			wantMsg:    "must be one of",
		},
		{
			name: "oversized resolution field",
			build: func(mw *multipart.Writer) {
				writePart(t, mw, "file", "a.pdf", "application/pdf", fileData)
				writePart(t, mw, "questions", "", "", validQuestions)
				writePart(t, mw, "resolution", "", "", bytes.Repeat([]byte("x"), 100))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   "invalid_resolution",
			wantMsg:    "too long",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rec := postMultipart(t, quietTestHandler(), tc.build)
			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d, body = %s", rec.Code, tc.wantStatus, rec.Body.String())
			}
			code, message := decodeErrorBody(t, rec)
			if code != tc.wantCode {
				t.Errorf("code = %q, want %q", code, tc.wantCode)
			}
			if !strings.Contains(message, tc.wantMsg) {
				t.Errorf("message %q does not contain %q", message, tc.wantMsg)
			}
			if rec.Header().Get("Cache-Control") != "no-store" {
				t.Errorf("Cache-Control = %q", rec.Header().Get("Cache-Control"))
			}
		})
	}
}
