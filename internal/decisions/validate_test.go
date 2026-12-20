package decisions

import (
	"strings"
	"testing"
)

const validQuestions = `{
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

func TestValidateQuestionsAccepts(t *testing.T) {
	valid := []struct {
		name string
		raw  string
	}{
		{"prd sample", validQuestions},
		{"noul minimal", `{"q":{"type":"noul","instructions":"Is it signed?"}}`},
		{"noul null criteria", `{"q":{"type":"noul","instructions":"Is it signed?","criteria":null}}`},
		{"choice empty description", `{"q":{"type":"choice","instructions":"Pick one","criteria":{"a":"","b":"Second"}}}`},
		{"score two levels", `{"q":{"type":"score","instructions":"Severity?","criteria":["Low","High"]}}`},
		{"option internal spaces", `{"q":{"type":"choice","instructions":"Pick one","criteria":{"none of these":"","other option":""}}}`},
		{"keys with underscore and dash", `{"a_b-C9":{"type":"noul","instructions":"Yes?"}}`},
		{"two typed-choice values in same type", `{"q":{"type":"choice","instructions":"Pick one","criteria":{"A":"a","b":"b","_x":"c"}}}`},
	}
	for _, tc := range valid {
		t.Run(tc.name, func(t *testing.T) {
			if err := ValidateQuestions([]byte(tc.raw)); err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
		})
	}
}

func TestValidateQuestionsLimits(t *testing.T) {
	// 1,000 questions is allowed; 1,001 is not.
	build := func(n int) []byte {
		var b strings.Builder
		b.WriteString("{")
		for i := 0; i < n; i++ {
			if i > 0 {
				b.WriteString(",")
			}
			b.WriteString(`"q`)
			b.WriteString(strings.Repeat("a", 1))
			b.WriteString(itoa(i))
			b.WriteString(`":{"type":"noul","instructions":"Yes?"}`)
		}
		b.WriteString("}")
		return []byte(b.String())
	}
	if err := ValidateQuestions(build(1000)); err != nil {
		t.Fatalf("1000 questions should be valid: %v", err)
	}
	assertInvalid(t, string(build(1001)), "between 1 and 1000")

	// 255 options is allowed; 256 is not.
	optionList := func(n int) string {
		parts := make([]string, n)
		for i := range parts {
			parts[i] = `"o` + itoa(i) + `":"desc"`
		}
		return `{"q":{"type":"choice","instructions":"Pick","criteria":{` + strings.Join(parts, ",") + `}}}`
	}
	if err := ValidateQuestions([]byte(optionList(255))); err != nil {
		t.Fatalf("255 options should be valid: %v", err)
	}
	assertInvalid(t, optionList(256), "between 2 and 255 options")

	// 255 levels is allowed; 256 is not.
	levelList := func(n int) string {
		parts := make([]string, n)
		for i := range parts {
			parts[i] = `"Level ` + itoa(i) + `"`
		}
		return `{"q":{"type":"score","instructions":"Rate","criteria":[` + strings.Join(parts, ",") + `]}}`
	}
	if err := ValidateQuestions([]byte(levelList(255))); err != nil {
		t.Fatalf("255 levels should be valid: %v", err)
	}
	assertInvalid(t, levelList(256), "between 2 and 255 levels")
}

func TestValidateQuestionsRejects(t *testing.T) {
	longKey := strings.Repeat("k", 65)
	longOption := strings.Repeat("x", 129)
	cases := []struct {
		name string
		raw  string
		want string // substring in error message
	}{
		{"empty object", `{}`, "between 1 and 1000"},
		{"array", `[]`, "JSON object"},
		{"null", `null`, "JSON object"},
		{"not json", `not json`, "JSON object"},
		{"trailing data", `{"q":{"type":"noul","instructions":"Yes"}} {}`, "trailing"},
		{"bad key space", `{"bad key":{"type":"noul","instructions":"Yes?"}}`, "key must be 1 to 64"},
		{"bad key slash", `{"a/b":{"type":"noul","instructions":"Yes?"}}`, "key must be"},
		{"long key", `{"` + longKey + `":{"type":"noul","instructions":"Yes?"}}`, "key must be"},
		{"question not object", `{"q":5}`, "JSON object"},
		{"missing type", `{"q":{"instructions":"Yes?"}}`, "type must be"},
		{"unknown type", `{"q":{"type":"ranking","instructions":"Yes?"}}`, `must be "noul", "choice", or "score"`},
		{"null type", `{"q":{"type":null,"instructions":"Yes?"}}`, "type must be"},
		{"missing instructions", `{"q":{"type":"noul"}}`, "instructions"},
		{"empty instructions", `{"q":{"type":"noul","instructions":""}}`, "instructions"},
		{"whitespace instructions", `{"q":{"type":"noul","instructions":"   \n\t"}}`, "instructions"},
		{"non-string instructions", `{"q":{"type":"noul","instructions":{"type":"text","text":"hi"}}}`, "instructions"},
		{"unknown question field", `{"q":{"type":"noul","instructions":"Yes?","weight":2}}`, "unknown field"},
		{"noul criteria wrong type", `{"q":{"type":"noul","instructions":"Yes?","criteria":["a","b"]}}`, "noul criteria"},
		{"noul criteria unknown field", `{"q":{"type":"noul","instructions":"Yes?","criteria":{"true_description":"a","maybe":"b"}}}`, "unknown field"},
		{"noul criteria non-string", `{"q":{"type":"noul","instructions":"Yes?","criteria":{"true_description":5}}}`, "noul criteria"},
		{"choice missing criteria", `{"q":{"type":"choice","instructions":"Pick"}}`, "choice criteria"},
		{"choice criteria null", `{"q":{"type":"choice","instructions":"Pick","criteria":null}}`, "choice criteria"},
		{"choice criteria array", `{"q":{"type":"choice","instructions":"Pick","criteria":["a","b"]}}`, "choice criteria"},
		{"choice one option", `{"q":{"type":"choice","instructions":"Pick","criteria":{"a":"A"}}}`, "between 2 and 255 options"},
		{"choice option empty key", `{"q":{"type":"choice","instructions":"Pick","criteria":{"":"A","b":""}}}`, "option key"},
		{"choice option leading space", `{"q":{"type":"choice","instructions":"Pick","criteria":{" a":"A","b":""}}}`, "start or end with a space"},
		{"choice option trailing space", `{"q":{"type":"choice","instructions":"Pick","criteria":{"a ":"A","b":""}}}`, "start or end with a space"},
		{"choice option tab", `{"q":{"type":"choice","instructions":"Pick","criteria":{"a\tb":"A","c":""}}}`, "control characters"},
		{"choice option newline", `{"q":{"type":"choice","instructions":"Pick","criteria":{"a\nb":"A","c":""}}}`, "control characters"},
		{"choice option nbsp", `{"q":{"type":"choice","instructions":"Pick","criteria":{"a\u00a0b":"A","c":""}}}`, "non-ASCII spaces"},
		{"choice option too long", `{"q":{"type":"choice","instructions":"Pick","criteria":{"` + longOption + `":"A","b":""}}}`, "at most 128 characters"},
		{"choice option non-string description", `{"q":{"type":"choice","instructions":"Pick","criteria":{"a":1,"b":""}}}`, "description must be a string"},
		{"score missing criteria", `{"q":{"type":"score","instructions":"Rate"}}`, "score criteria"},
		{"score criteria object", `{"q":{"type":"score","instructions":"Rate","criteria":{"a":"A","b":"B"}}}`, "score criteria"},
		{"score one level", `{"q":{"type":"score","instructions":"Rate","criteria":["Only"]}}`, "between 2 and 255 levels"},
		{"score empty level", `{"q":{"type":"score","instructions":"Rate","criteria":["Low",""]}}`, "level 1 must be a non-empty string"},
		{"score whitespace level", `{"q":{"type":"score","instructions":"Rate","criteria":["Low","  "]}}`, "level 1 must be a non-empty string"},
		{"score non-string level", `{"q":{"type":"score","instructions":"Rate","criteria":["Low",2]}}`, "level 1 must be a non-empty string"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			assertInvalid(t, tc.raw, tc.want)
		})
	}
}

func TestValidationErrorNamesQuestionKey(t *testing.T) {
	err := ValidateQuestions([]byte(`{"has_lock_in":{"type":"choice","instructions":"Pick","criteria":{"only":"One"}}}`))
	if err == nil {
		t.Fatal("expected error")
	}
	msg := err.Error()
	if !strings.Contains(msg, `"has_lock_in"`) {
		t.Errorf("message %q does not name the question key", msg)
	}
	if !strings.Contains(msg, "between 2 and 255 options") {
		t.Errorf("message %q does not name the rule", msg)
	}
}

func TestOptionKeyProblem(t *testing.T) {
	ok := []string{"a", "under_30_days", "none of these", "naïve option", "x-y_z 9"}
	for _, k := range ok {
		if rule := OptionKeyProblem(k); rule != "" {
			t.Errorf("OptionKeyProblem(%q) = %q, want valid", k, rule)
		}
	}
	bad := []string{"", " a", "a ", "a\tb", "a\nb", "a\u00a0b", "a\u3000b", "a\x00b", strings.Repeat("é", 129)}
	for _, k := range bad {
		if rule := OptionKeyProblem(k); rule == "" {
			t.Errorf("OptionKeyProblem(%q) should be invalid", k)
		}
	}
	// 128 four-byte runes = 512 bytes is still within both caps.
	maxKey := strings.Repeat("😀", 128)
	if rule := OptionKeyProblem(maxKey); rule != "" {
		t.Errorf("128 four-byte runes should be valid, got %q", rule)
	}
}

func TestValidateResolution(t *testing.T) {
	ok := []struct{ block, res string }{
		{"image", "low"}, {"image", "medium"}, {"image", "high"}, {"image", "ultra_high"},
		{"document", "low"}, {"document", "medium"}, {"document", "high"},
		{"video", "low"}, {"video", "medium"}, {"video", "high"},
	}
	for _, tc := range ok {
		if err := ValidateResolution(tc.block, tc.res); err != nil {
			t.Errorf("ValidateResolution(%q, %q) = %v, want nil", tc.block, tc.res, err)
		}
	}
	bad := []struct{ block, res string }{
		{"document", "ultra_high"},
		{"video", "ultra_high"},
		{"audio", "low"},
		{"audio", "medium"},
		{"image", "highest"},
		{"image", ""},
		{"unknown", "low"},
	}
	for _, tc := range bad {
		if err := ValidateResolution(tc.block, tc.res); err == nil {
			t.Errorf("ValidateResolution(%q, %q) should fail", tc.block, tc.res)
		}
	}
}

func assertInvalid(t *testing.T, raw, wantSubstring string) {
	t.Helper()
	err := ValidateQuestions([]byte(raw))
	if err == nil {
		t.Fatalf("expected error containing %q, got nil", wantSubstring)
	}
	if !strings.Contains(err.Error(), wantSubstring) {
		t.Fatalf("error %q does not contain %q", err.Error(), wantSubstring)
	}
	var ve *ValidationError
	if !asValidationError(err, &ve) {
		t.Fatalf("error type %T is not *ValidationError", err)
	}
}

func asValidationError(err error, target **ValidationError) bool {
	ve, ok := err.(*ValidationError)
	if ok {
		*target = ve
	}
	return ok
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var buf [20]byte
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	return string(buf[i:])
}
