// Package decisions holds the Decisions API wire types, question validation,
// and the single upstream HTTP client.
package decisions

import "encoding/json"

const (
	// Model is the only model this app calls.
	Model = "gemini-decision-2"
	// DecidePath is the upstream endpoint path on the Gemini Developer API.
	DecidePath = "/v1beta/decisions"
	// DefaultBaseURL is the upstream host.
	DefaultBaseURL = "https://generativelanguage.googleapis.com"
)

// InputBlock is one shared-input content block in the Interactions API schema
// the Decisions API uses. Field names are exact: type, data, mime_type,
// resolution (not inlineData, not mimeType).
type InputBlock struct {
	Type       string `json:"type"`
	Data       string `json:"data"`
	MimeType   string `json:"mime_type"`
	Resolution string `json:"resolution,omitempty"`
}

// UpstreamRequest is the exact JSON body sent to POST /v1beta/decisions.
// Questions is the already-validated raw JSON object the client submitted, so
// no field gets reshaped on the way through.
type UpstreamRequest struct {
	Model     string          `json:"model"`
	Input     []InputBlock    `json:"input"`
	Questions json.RawMessage `json:"questions"`
}

// UpstreamInput is the validated file plus its resolved block metadata. Raw
// file bytes enter here and are base64-encoded inside the client.
type UpstreamInput struct {
	BlockType  string
	MimeType   string
	Resolution string
	Data       []byte
}

// Result is what the proxy needs from a successful upstream call. Answers and
// Usage are passed through untouched; ElapsedMs is measured around the upstream
// call only.
type Result struct {
	Answers   map[string]json.RawMessage
	Usage     json.RawMessage
	ElapsedMs int64
}
