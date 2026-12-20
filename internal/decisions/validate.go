package decisions

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Limits from the Decisions API reference.
const (
	MaxQuestions      = 1000
	MinOptions        = 2
	MaxOptions        = 255
	MinLevels         = 2
	MaxLevels         = 255
	MaxQuestionKeyLen = 64
	MaxOptionKeyRunes = 128
	MaxOptionKeyBytes = 512
)

// ValidationError carries the question key so the client can point at the
// offending row. For payload-level errors Question is empty.
type ValidationError struct {
	Question string
	Message  string
}

func (e *ValidationError) Error() string {
	if e.Question == "" {
		return e.Message
	}
	return fmt.Sprintf("question %q: %s", e.Question, e.Message)
}

func verr(q, format string, args ...any) error {
	return &ValidationError{Question: q, Message: fmt.Sprintf(format, args...)}
}

type rawQuestion struct {
	Type         json.RawMessage `json:"type"`
	Instructions json.RawMessage `json:"instructions"`
	Criteria     json.RawMessage `json:"criteria"`
}

// ValidateQuestions checks a questions JSON object against every documented
// rule: object shape, count, key pattern, type, instructions presence,
// criteria counts/shapes, and option-key character rules. The raw bytes are
// forwarded unchanged once this returns nil.
func ValidateQuestions(raw []byte) error {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || trimmed[0] != '{' {
		return verr("", "questions must be a JSON object mapping keys to questions")
	}
	var top map[string]json.RawMessage
	dec := json.NewDecoder(bytes.NewReader(trimmed))
	if err := dec.Decode(&top); err != nil {
		return verr("", "questions must be a JSON object mapping keys to questions: %v", err)
	}
	if err := ensureEOF(dec); err != nil {
		return verr("", "questions contains trailing data after the JSON object")
	}
	if top == nil {
		return verr("", "questions must be a JSON object mapping keys to questions")
	}
	if len(top) < 1 || len(top) > MaxQuestions {
		return verr("", "questions must contain between 1 and %d questions (got %d)", MaxQuestions, len(top))
	}

	keys := make([]string, 0, len(top))
	for k := range top {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, key := range keys {
		if !validQuestionKey(key) {
			return verr(key, "key must be 1 to %d characters matching [A-Za-z0-9_-]+", MaxQuestionKeyLen)
		}
		if err := validateQuestion(key, top[key]); err != nil {
			return err
		}
	}
	return nil
}

func validQuestionKey(k string) bool {
	if len(k) < 1 || len(k) > MaxQuestionKeyLen {
		return false
	}
	for i := 0; i < len(k); i++ {
		c := k[i]
		switch {
		case c >= 'A' && c <= 'Z':
		case c >= 'a' && c <= 'z':
		case c >= '0' && c <= '9':
		case c == '_' || c == '-':
		default:
			return false
		}
	}
	return true
}

func validateQuestion(key string, raw json.RawMessage) error {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || trimmed[0] != '{' {
		return verr(key, "question must be a JSON object")
	}
	dec := json.NewDecoder(bytes.NewReader(trimmed))
	dec.DisallowUnknownFields()
	var q rawQuestion
	if err := dec.Decode(&q); err != nil {
		return verr(key, "invalid question object: %v", err)
	}
	if err := ensureEOF(dec); err != nil {
		return verr(key, "invalid question object: trailing data")
	}

	typ, ok := decodeString(q.Type)
	if !ok || typ == "" {
		return verr(key, `type must be "noul", "choice", or "score"`)
	}
	instr, ok := decodeString(q.Instructions)
	if !ok || strings.TrimSpace(instr) == "" {
		return verr(key, "instructions must be a non-empty text string")
	}

	switch typ {
	case "noul":
		return validateNoulCriteria(key, q.Criteria)
	case "choice":
		return validateChoiceCriteria(key, q.Criteria)
	case "score":
		return validateScoreCriteria(key, q.Criteria)
	default:
		return verr(key, `type %q must be "noul", "choice", or "score"`, typ)
	}
}

func validateNoulCriteria(key string, raw json.RawMessage) error {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return nil // optional
	}
	if trimmed[0] != '{' {
		return verr(key, "noul criteria must be an object with true_description and false_description")
	}
	dec := json.NewDecoder(bytes.NewReader(trimmed))
	dec.DisallowUnknownFields()
	var c struct {
		TrueDescription  *string `json:"true_description"`
		FalseDescription *string `json:"false_description"`
	}
	if err := dec.Decode(&c); err != nil {
		return verr(key, "noul criteria: %v", err)
	}
	if err := ensureEOF(dec); err != nil {
		return verr(key, "noul criteria: trailing data")
	}
	return nil
}

func validateChoiceCriteria(key string, raw json.RawMessage) error {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return verr(key, "choice criteria is required and must map at least 2 option keys to descriptions")
	}
	if trimmed[0] != '{' {
		return verr(key, "choice criteria must be an object mapping option keys to descriptions")
	}
	var options map[string]json.RawMessage
	if err := json.Unmarshal(trimmed, &options); err != nil {
		return verr(key, "choice criteria must be an object mapping option keys to descriptions: %v", err)
	}
	if options == nil {
		return verr(key, "choice criteria must be an object mapping option keys to descriptions")
	}
	if n := len(options); n < MinOptions || n > MaxOptions {
		return verr(key, "choice criteria must contain between %d and %d options (got %d)", MinOptions, MaxOptions, n)
	}
	optKeys := make([]string, 0, len(options))
	for k := range options {
		optKeys = append(optKeys, k)
	}
	sort.Strings(optKeys)
	for _, optKey := range optKeys {
		if rule := OptionKeyProblem(optKey); rule != "" {
			return verr(key, "choice option key %q: %s", optKey, rule)
		}
		if _, ok := decodeString(options[optKey]); !ok {
			return verr(key, "choice option %q: description must be a string (empty string is allowed)", optKey)
		}
	}
	return nil
}

func validateScoreCriteria(key string, raw json.RawMessage) error {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return verr(key, "score criteria is required and must be an array of at least 2 levels")
	}
	if trimmed[0] != '[' {
		return verr(key, "score criteria must be an array of level descriptions ordered lowest to highest")
	}
	var levels []json.RawMessage
	if err := json.Unmarshal(trimmed, &levels); err != nil {
		return verr(key, "score criteria must be an array of level descriptions: %v", err)
	}
	if n := len(levels); n < MinLevels || n > MaxLevels {
		return verr(key, "score criteria must contain between %d and %d levels (got %d)", MinLevels, MaxLevels, n)
	}
	for i, lvl := range levels {
		s, ok := decodeString(lvl)
		if !ok || strings.TrimSpace(s) == "" {
			return verr(key, "score level %d must be a non-empty string", i)
		}
	}
	return nil
}

// OptionKeyProblem returns a human-readable rule violation for a choice option
// key, or "" when the key is valid. Rules: 1 to 128 characters, at most 512
// UTF-8 bytes, internal ASCII spaces allowed, no leading/trailing space, no
// control characters, and no non-ASCII spaces.
func OptionKeyProblem(k string) string {
	if k == "" {
		return "must be 1 to 128 characters"
	}
	if utf8.RuneCountInString(k) > MaxOptionKeyRunes {
		return fmt.Sprintf("must be at most %d characters", MaxOptionKeyRunes)
	}
	if len(k) > MaxOptionKeyBytes {
		return fmt.Sprintf("must be at most %d UTF-8 bytes", MaxOptionKeyBytes)
	}
	runes := []rune(k)
	if unicode.IsSpace(runes[0]) || unicode.IsSpace(runes[len(runes)-1]) {
		return "must not start or end with a space"
	}
	for _, r := range runes {
		if unicode.IsControl(r) {
			return "must not contain control characters"
		}
		if unicode.IsSpace(r) && r != ' ' {
			return "must not contain non-ASCII spaces"
		}
	}
	return ""
}

// ValidateResolution checks an explicit resolution against the block type.
// Callers omit resolution entirely for audio blocks; passing any non-empty
// value for audio is rejected here.
func ValidateResolution(blockType, resolution string) error {
	switch blockType {
	case "image", "document", "video", "audio":
	default:
		return &ValidationError{Message: fmt.Sprintf("unknown block type %q", blockType)}
	}
	switch resolution {
	case "low", "medium", "high", "ultra_high":
	default:
		return &ValidationError{Message: fmt.Sprintf("resolution %q must be one of low, medium, high, ultra_high", resolution)}
	}
	if blockType == "audio" {
		return &ValidationError{Message: "audio blocks have no resolution setting"}
	}
	if resolution == "ultra_high" && (blockType == "document" || blockType == "video") {
		return &ValidationError{Message: fmt.Sprintf("resolution %q is not supported for %s blocks", resolution, blockType)}
	}
	return nil
}

// decodeString strictly decodes a JSON string (null and other types fail).
func decodeString(raw json.RawMessage) (string, bool) {
	t := bytes.TrimSpace(raw)
	if len(t) == 0 || t[0] != '"' {
		return "", false
	}
	var s string
	if err := json.Unmarshal(t, &s); err != nil {
		return "", false
	}
	return s, true
}

func ensureEOF(dec *json.Decoder) error {
	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		if err == nil {
			return fmt.Errorf("trailing data")
		}
		return err
	}
	return nil
}
