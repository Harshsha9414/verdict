# Verdict — one file in, a typed answer per question

Implementation of the product spec in [verdict-prd-2762b29c.md](./verdict-prd-2762b29c.md): a single-request checklist runner on Gemini Decision 2 (`gemini-decision-2`, `POST /v1beta/decisions`).

## Layout

| Path | What it is |
| --- | --- |
| `cmd/decisions/` | Go proxy entrypoint (`net/http` only, stdlib only) |
| `internal/api/` | `POST /api/decide` handler, error shape/status mapping, multipart validation |
| `internal/media/` | MIME allowlist, block mapping, per-type byte caps, extension fallback table |
| `internal/decisions/` | Decisions API wire types, question validation, single upstream client |
| `web/` | Next.js app (App Router, TypeScript, Tailwind, shadcn/ui) — built after the backend |
| `docker-compose.yml` | local stack — added with the frontend |

## API tier

This project is configured and tested on the **free tier** of the Gemini API: *Google uses what you upload to improve its products.*

- Do not upload anything confidential.
- The app shows the exact free-tier disclosure above the submit button, before any upload can happen.
- If this app is ever pointed at real client work, use a **paid API key** first: the paid tier turns the training use off.

## Backend: Go proxy

Requirements: Go 1.25+ (stdlib only, no third-party modules).

```sh
cp .env.example .env    # put GEMINI_API_KEY=... in it (.env is gitignored)
go run ./cmd/decisions  # listens on :8080 (override with -addr or ADDR)
go test ./...
```

`GEMINI_API_KEY` is read only from the server process environment (a local `.env` is loaded at startup; real environment variables win). The process exits immediately if the key is empty. The key is never sent to the browser, never put in a `NEXT_PUBLIC_*` variable, never logged, and never included in an error response.

### `POST /api/decide` (`multipart/form-data`)

| Field | Required | Notes |
| --- | --- | --- |
| `file` | yes | one binary part; its `Content-Type` is the declared MIME type. Both the declared type and the filename extension must be supported and must agree. |
| `questions` | yes | JSON string holding the questions map exactly as the API takes it |
| `resolution` | no | `low`, `medium`, `high` or `ultra_high`; default `medium`; `ultra_high` is rejected for document and video blocks; audio has no resolution setting and must omit it |

Success (HTTP 200):

```json
{
  "answers": { "...": "exactly as Google returned it" },
  "usage": { "...": "exactly as Google returned it" },
  "elapsed_ms": 1859
}
```

`answers` and `usage` are passed through unchanged. `elapsed_ms` is measured around the upstream call only.

Every failure uses `{"error":{"code":"...","message":"..."}}`:

| Code | HTTP | When |
| --- | --- | --- |
| `invalid_questions` | 400 | count, key pattern, type, instructions, option or level rule broken; the message names the rule and the question key |
| `invalid_resolution` | 400 | bad resolution value or not allowed for the block type |
| `bad_request` | 400 | duplicate, missing (other than file/questions) or unknown form field |
| `blocked` | 400 | Google safety block; `message` is Google's own code (`safety`, `prohibited_content`, `blocklist`, `image_safety`, `content_blocked`) and nothing else from Google's body |
| `file_too_large` | 413 | over 100 MB, over 50 MB for a PDF, or request body over 110 MB |
| `unsupported_media_type` | 415 | MIME not on the allowlist, or declared type contradicts the extension |
| `empty_file` | 422 | zero-byte file, missing file, or a body that did not parse as multipart |
| `rate_limited` | 429 | Google returned 429; `Retry-After` is forwarded as a response header when Google sent it |
| `upstream_error` | 502 | Google 5xx, unexpected status, or unparseable body; the upstream body is never echoed |
| `upstream_timeout` | 504 | the 120 second deadline expired |
| `method_not_allowed` | 405 | not POST |
| `not_found` | 404 | unknown route |

Behavior:

- Request body capped at 110 MB with `http.MaxBytesReader`; multipart is read streaming with `r.MultipartReader()`, so nothing is buffered to disk.
- 120 second upstream timeout (client + `context.WithTimeout`), one reused `http.Client`, no retries, 15 second header read timeout, graceful shutdown.
- `Cache-Control: no-store` on every proxy response. No CORS headers: the app and proxy are served same-origin.
- Structured JSON logs carry only `request_id`, method, status, `error_code`, `mime_type`, `byte_size`, `upstream_status`, `total_input_tokens`, `elapsed_ms`. No file bytes, no base64, no filenames, no question text, no answers, no key.
- No persistence: no disk writes, no database, no cache, no temp files.

## Live verification — 20 Dec 2026

The Decisions API guide and API reference were re-read before writing the client. The table fields, 30 MIME types, question limits, resolution rules, safety `error.code` and response shape matched the PRD. One extra upstream field exists (`processing.page_options` on documents); it is not sent.

Probes made against Google with the free-tier key:

1. Direct `curl` with a text input and one `noul` question: **HTTP 200**.
   - Confirms `x-goog-api-key` is the working auth header (marked unverified in the PRD).
   - Confirms `POST /v1beta/decisions` with `{"model":"gemini-decision-2","input":...,"questions":...}`.
   - Result: `is_damaged.noul = 0.996287...`, `confidence = 0.996287...`, `usage.total_input_tokens = 80`, `usage.total_output_tokens = 0`.
2. Through this Go proxy: synthetic 1-page PDF (942 bytes) with the three-question example (noul + choice + score): **HTTP 200** in `elapsed_ms = 1859`.
   - `has_lock_in.noul = 0.995143...`
   - `notice_period.choice = thirty_to_sixty_days`, `confidence = 0.954519...`
   - `termination_risk.score = 1.138365...`, `confidence = 0.654219...` (spread-aware)
   - `usage.total_input_tokens = 1009` (`text: 489`, `image: 520`), `total_output_tokens = 0`.
3. Rejections through the running binary, with no upstream call:
   - `.docx` as `application/octet-stream` → `415 unsupported_media_type`
   - choice question with one option → `400 invalid_questions`
   - 61.4 MB PDF → `413 file_too_large` with the exact copy: *"This PDF is 61.4 MB. The limit for a PDF is 50 MB.\n\nSplit it into two PDFs and run each one separately. Nothing was uploaded."*
   - missing `questions` field → `400 invalid_questions`
4. Proxy logs from the successful call contained `byte_size`, `mime_type`, `elapsed_ms`, `total_input_tokens`, `request_id` and none of the file or question text.

## Measurements

### Token anchors

| Type | Constant | Source |
| --- | --- | --- |
| PDF, default (`medium`) | ~520 image tokens per page, plus extracted text tokens | Google Decisions API docs, read 20 Dec 2026 |
| PDF, `low` | ~266 image tokens per page | Google Decisions API docs, read 20 Dec 2026 |
| Context window | 262,144 tokens | Google Decisions API docs, read 20 Dec 2026 |
| Live observation | 942-byte 1-page PDF at `medium`: 1009 total (489 text + 520 image) | measured 20 Dec 2026 |

Per-megapixel image, per-minute audio and per-minute video constants: **pending measurement** (five synthetic files per type). They will live in `web/lib/tokens.ts` with the measured value and date next to each constant.

### Latency

| File | Type | Size | Resolution | `elapsed_ms` | Total input tokens |
| --- | --- | --- | --- | --- | --- |
| synthetic `mini-lease.pdf` (1 page) | PDF | 942 B | medium | 1859 | 1009 |

The full table (5 files per type at small/medium/large) is **pending**; it will be filled from real calls in the frontend phase.

### Still unverified

- Token counts per image megapixel, per minute of audio, per minute of video.
- Latency across a realistic size matrix.
- How often safety filters fire on ordinary contracts.
- A Go SDK for the Decisions API is not needed; the proxy uses raw REST.
