package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestEnvOr(t *testing.T) {
	t.Setenv("VERDICT_TEST_ADDR", ":9999")
	if got := envOr("VERDICT_TEST_ADDR", ":8080"); got != ":9999" {
		t.Errorf("envOr with env set = %q, want :9999", got)
	}
	if got := envOr("VERDICT_TEST_UNSET_ADDR", ":8080"); got != ":8080" {
		t.Errorf("envOr with env unset = %q, want :8080", got)
	}
}

func TestLoadEnvFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, ".env")
	content := strings.Join([]string{
		"# comment line",
		"",
		"VERDICT_TEST_PLAIN=bar",
		`export VERDICT_TEST_DOUBLE="hello world"`,
		"VERDICT_TEST_SINGLE='single value'",
		"VERDICT_TEST_EMPTY=",
		"VERDICT_TEST_SPACED = trimmed value ",
		"VERDICT_TEST_EXISTING=from-file",
		"this line has no equals",
	}, "\n")
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{
		"VERDICT_TEST_PLAIN", "VERDICT_TEST_DOUBLE", "VERDICT_TEST_SINGLE",
		"VERDICT_TEST_EMPTY", "VERDICT_TEST_SPACED", "VERDICT_TEST_EXISTING",
	} {
		t.Setenv(key, "")
	}
	if err := os.Unsetenv("VERDICT_TEST_EMPTY"); err != nil {
		t.Fatal(err)
	}
	t.Setenv("VERDICT_TEST_EXISTING", "from-env")

	if err := loadEnvFile(path); err != nil {
		t.Fatalf("loadEnvFile error: %v", err)
	}
	want := map[string]string{
		"VERDICT_TEST_PLAIN":    "bar",
		"VERDICT_TEST_DOUBLE":   "hello world",
		"VERDICT_TEST_SINGLE":   "single value",
		"VERDICT_TEST_EMPTY":    "",
		"VERDICT_TEST_SPACED":   "trimmed value",
		"VERDICT_TEST_EXISTING": "from-env",
	}
	for key, expected := range want {
		if got := os.Getenv(key); got != expected {
			t.Errorf("%s = %q, want %q", key, got, expected)
		}
	}
}

func TestLoadEnvFileMissingIsNotAnError(t *testing.T) {
	if err := loadEnvFile(filepath.Join(t.TempDir(), "does-not-exist.env")); err != nil {
		t.Errorf("missing env file returned error: %v", err)
	}
}

func TestHealthHandler(t *testing.T) {
	t.Run("GET", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
		rec := httptest.NewRecorder()
		healthHandler(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d", rec.Code)
		}
		if rec.Header().Get("Cache-Control") != "no-store" {
			t.Errorf("Cache-Control = %q", rec.Header().Get("Cache-Control"))
		}
		if strings.TrimSpace(rec.Body.String()) != `{"ok":true}` {
			t.Errorf("body = %q", rec.Body.String())
		}
	})
	t.Run("HEAD has no body", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodHead, "/healthz", nil)
		rec := httptest.NewRecorder()
		healthHandler(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d", rec.Code)
		}
		if rec.Body.Len() != 0 {
			t.Errorf("HEAD body = %q, want empty", rec.Body.String())
		}
	})
	t.Run("POST rejected with error shape", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/healthz", nil)
		rec := httptest.NewRecorder()
		healthHandler(rec, req)
		if rec.Code != http.StatusMethodNotAllowed {
			t.Fatalf("status = %d, want 405", rec.Code)
		}
		if rec.Header().Get("Allow") != "GET, HEAD" {
			t.Errorf("Allow = %q", rec.Header().Get("Allow"))
		}
		var body struct {
			Error struct {
				Code string `json:"code"`
			} `json:"error"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatalf("error body is not JSON: %v", err)
		}
		if body.Error.Code != "method_not_allowed" {
			t.Errorf("code = %q", body.Error.Code)
		}
	})
}
