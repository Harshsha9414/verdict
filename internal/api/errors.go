package api

import (
	"encoding/json"
	"net/http"
)

// ErrorCode is the machine-readable code in every failure body.
type ErrorCode string

const (
	ErrInvalidQuestions  ErrorCode = "invalid_questions"
	ErrInvalidResolution ErrorCode = "invalid_resolution"
	ErrBadRequest        ErrorCode = "bad_request"
	ErrBlocked           ErrorCode = "blocked"
	ErrFileTooLarge      ErrorCode = "file_too_large"
	ErrUnsupportedMedia  ErrorCode = "unsupported_media_type"
	ErrEmptyFile         ErrorCode = "empty_file"
	ErrRateLimited       ErrorCode = "rate_limited"
	ErrUpstreamRejected  ErrorCode = "upstream_rejected"
	ErrUpstreamError     ErrorCode = "upstream_error"
	ErrUpstreamTimeout   ErrorCode = "upstream_timeout"
	ErrMethodNotAllowed  ErrorCode = "method_not_allowed"
	ErrNotFound          ErrorCode = "not_found"
)

// statusFor is the single mapping from error code to HTTP status.
func statusFor(code ErrorCode) int {
	switch code {
	case ErrInvalidQuestions, ErrInvalidResolution, ErrBadRequest, ErrBlocked, ErrUpstreamRejected:
		return http.StatusBadRequest
	case ErrFileTooLarge:
		return http.StatusRequestEntityTooLarge
	case ErrUnsupportedMedia:
		return http.StatusUnsupportedMediaType
	case ErrEmptyFile:
		return http.StatusUnprocessableEntity
	case ErrRateLimited:
		return http.StatusTooManyRequests
	case ErrUpstreamError:
		return http.StatusBadGateway
	case ErrUpstreamTimeout:
		return http.StatusGatewayTimeout
	case ErrMethodNotAllowed:
		return http.StatusMethodNotAllowed
	case ErrNotFound:
		return http.StatusNotFound
	default:
		return http.StatusInternalServerError
	}
}

type errorEnvelope struct {
	Error errorDetail `json:"error"`
}

type errorDetail struct {
	Code    ErrorCode `json:"code"`
	Message string    `json:"message"`
}

// WriteError writes the one error shape every failure uses. It never logs or
// echoes upstream bodies; callers pass only messages they constructed.
func WriteError(w http.ResponseWriter, code ErrorCode, message string) {
	payload, err := json.Marshal(errorEnvelope{Error: errorDetail{Code: code, Message: message}})
	if err != nil {
		payload = []byte(`{"error":{"code":"upstream_error","message":"Internal error."}}`)
		code = ErrUpstreamError
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(statusFor(code))
	_, _ = w.Write(append(payload, '\n'))
}
