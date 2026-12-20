// Command decisions runs the Go proxy for the checklist app. It holds
// GEMINI_API_KEY, accepts POST /api/decide, forwards one request to Google,
// and stores nothing.
package main

import (
	"context"
	"errors"
	"flag"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"decisions-checklist/internal/api"
	"decisions-checklist/internal/decisions"
)

func main() {
	// Loopback by default: the proxy has no authentication, so binding every
	// interface by accident would let anyone on the network spend the API key.
	// Docker Compose sets ADDR=":8080" explicitly, where the network is private.
	addr := flag.String("addr", envOr("ADDR", "127.0.0.1:8080"), "listen address")
	envFile := flag.String("env-file", envOr("ENV_FILE", ".env"), "optional .env file to load (missing file is ignored)")
	flag.Parse()

	if err := loadEnvFile(*envFile); err != nil {
		slog.Error("could not read env file", "path", *envFile, "error", err)
		os.Exit(1)
	}
	apiKey := strings.TrimSpace(os.Getenv("GEMINI_API_KEY"))
	if apiKey == "" {
		slog.Error("GEMINI_API_KEY is empty; set it in the environment or in .env before starting")
		os.Exit(1)
	}

	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(logger)

	client := decisions.NewClient(apiKey)
	decide := api.NewHandler(client, logger)

	mux := http.NewServeMux()
	mux.Handle("/api/decide", decide)
	mux.HandleFunc("/healthz", healthHandler)

	// Unknown paths get the same JSON error shape as every other failure.
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, pattern := mux.Handler(r); pattern == "" {
			api.WriteError(w, api.ErrNotFound, "Not found.")
			return
		}
		mux.ServeHTTP(w, r)
	})

	srv := &http.Server{
		Addr:              *addr,
		Handler:           handler,
		ReadHeaderTimeout: 15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	errCh := make(chan error, 1)
	go func() {
		logger.Info("listening", "addr", *addr)
		errCh <- srv.ListenAndServe()
	}()

	select {
	case err := <-errCh:
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Error("server stopped", "error", err)
			os.Exit(1)
		}
	case <-ctx.Done():
		logger.Info("shutting down")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := srv.Shutdown(shutdownCtx); err != nil {
			logger.Error("graceful shutdown failed", "error", err)
		}
	}
}

func healthHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		api.WriteError(w, api.ErrMethodNotAllowed, "Use GET.")
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	if r.Method == http.MethodGet {
		_, _ = w.Write([]byte("{\"ok\":true}\n"))
	}
}

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

// loadEnvFile reads simple KEY=VALUE lines into the environment for local
// development. Variables already set in the real environment win, and a
// missing file is not an error. It never logs values.
func loadEnvFile(path string) error {
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	for _, line := range strings.Split(string(data), "\n") {
		line = strings.TrimSpace(strings.TrimSuffix(line, "\r"))
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		line = strings.TrimPrefix(line, "export ")
		key, val, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		key = strings.TrimSpace(key)
		val = strings.TrimSpace(val)
		if len(val) >= 2 {
			first, last := val[0], val[len(val)-1]
			if (first == '"' && last == '"') || (first == '\'' && last == '\'') {
				val = val[1 : len(val)-1]
			}
		}
		if key == "" || os.Getenv(key) != "" {
			continue
		}
		if err := os.Setenv(key, val); err != nil {
			return err
		}
	}
	return nil
}
