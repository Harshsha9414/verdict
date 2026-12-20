# Verdict — one file in, a typed answer per question

Implementation of [verdict-prd-2762b29c.md](./verdict-prd-2762b29c.md) on Gemini Decision 2 (`gemini-decision-2`, `POST /v1beta/decisions`):

- **Frontend:** the reference Next.js app from `verdict-3ebc6fae.zip` in `web/` (App Router, Tailwind v3, Radix/shadcn primitives, Inter).
- **Backend:** a thin Go proxy at the repository root (`net/http` only, stdlib only) that holds `GEMINI_API_KEY`, validates everything, makes one upstream call, and stores nothing.

```
browser ── multipart ──▶ Next /api/decide route ──▶ Go proxy :8080 ──▶ Google Decisions API
         (same origin)       (streams only)            (one call, nothing stored)
```

## Quick start (local)

Prerequisites: Go 1.25+, Node 22+.

```sh
# 1. Key: create .env in the repo root (gitignored)
cp .env.example .env             # set GEMINI_API_KEY=...

# 2. Go proxy (reads .env automatically)
go run ./cmd/decisions           # http://localhost:8080

# 3. Frontend, in another terminal
cd web
npm ci
npm run dev                      # http://localhost:3000
```

Open http://localhost:3000. The Next route handler at `web/app/api/decide/route.ts` streams `/api/decide` to the Go proxy (`PROXY_URL`, default `http://127.0.0.1:8080`); the browser never talks to Google and never sees a key.

## Docker Compose

```sh
# .env in the repo root with GEMINI_API_KEY=...
docker compose up --build        # http://localhost:3000
docker compose down
```

- Only the `web` service publishes a port (`3000`). The `proxy` service is reachable only on the Compose network at `http://proxy:8080`; the key is passed only to the proxy container.
- Same origin: the browser only ever sees port 3000. No wildcard CORS anywhere.

## Layout

| Path | What it is |
| --- | --- |
| `cmd/decisions/` | Go proxy entrypoint: env/.env loading, fail-fast on empty key, `http.Server`, `/healthz`, graceful shutdown |
| `internal/api/` | `POST /api/decide` handler, error codes/status mapping, streaming multipart parsing |
| `internal/media/` | 30-type MIME allowlist, block mapping, 50/100 MB caps, extension fallback, declared-type-vs-extension check, oversize copy |
| `internal/decisions/` | Decisions API wire types, question validation, one reused upstream HTTP client (120 s timeout, no retries) |
| `web/` | Reference Next.js frontend from your zip, wired to the Go proxy (see `web/README.md`) |
| `scripts/` | Dev measurement tooling (`gen_samples.py`, `measure_samples.mjs`) |
| `Dockerfile`, `docker-compose.yml` | Container setup (proxy + web) |
| `verdict-prd-2762b29c.md` | Product spec |

## API tier

This project is tested against the **free tier** of the Gemini API: *Google uses what you upload to improve its products.*

- Do not upload anything confidential.
- The free-tier disclosure banner has been removed from the frontend on request. Nothing confidential should be uploaded with a free-tier key.
- If this app is ever pointed at real client work, use a **paid API key** first: the paid tier turns the training use off.

## Frontend (reference app in `web/`)

Replaced my earlier custom frontend with the exact reference app from your zip; the design, screens and components are unchanged. Three screens:

1. **Upload** (`app/page.tsx`): drag/drop or browse; MIME allowlist with extension fallback (Safari `.heic` with empty `File.type`); size caps with the rejection/oversize copy; byte-based token estimate against 262,144 with 150k warn / 240k hard stop; Medium/Low resolution toggle for PDFs; "Continue to questions" and "Use the rental agreement example".
2. **Questions** (`app/questions/page.tsx` + `components/question-row.tsx`): three question types per row, auto-growing instructions, choice options, score levels (0-indexed), Pick one / Tick all that apply toggle with the per-option question count, live validation, question count vs 1,000, file summary, Run checklist, and the list of compiled keys that will be sent.
3. **Results** (`app/results/page.tsx` + `components/verdict-rows.tsx`): one row per question in order, typed yes/no, single choice (winner, stacked strip, expandable option list), rubric score (most-likely level, expected score, per-level bars), tick-all as one table, one confidence bar/number with the shared 0.70 floor highlighted, Copy JSON, keyboard-friendly loading skeleton, error and empty states.

Presets are in `web/lib/presets.ts` (editable rows, nothing locked): Rental agreement (5 rows → 8 compiled questions), Job offer (4 → 4), Insurance policy (3 → 3).

**Wiring changes made only where the reference code assumed its own API route:**

- `web/app/api/decide/route.ts` is a same-origin streaming forwarder to the Go proxy (replacing the direct-Google/simulator route so the key stays server-side in Go and all validation/error mapping comes from the tested backend).
- `web/lib/store.tsx`:
  - sends the file part with the resolved MIME type as its `Content-Type` (so Safari `.heic` and Chrome `.mov` quirks reach the proxy correctly);
  - omits `resolution` for audio blocks (the API has no audio resolution setting; the proxy rejects it);
  - after a reload, shows a clear error instead of inventing zero bytes for a file that is no longer in memory;
  - logs the estimate-vs-actual token ratio as a number only.
- `web/lib/compile.ts`: flags a score rubric that contains an empty level (the proxy rejects empty levels).
- `web/next.config.mjs`: adds `output: "standalone"` for the Docker image; `web/Dockerfile` updated for npm + standalone.

Not changed: the visual design, copy, presets, routes, the frontend's own validation copy, and its byte-based token estimator (`web/lib/tokens.ts`). The measured token constants are documented below; the frontend estimator still uses the reference build's heuristic.

## Backend: Go proxy

Requirements: Go 1.25+ (stdlib only, no third-party modules).

```sh
cp .env.example .env    # GEMINI_API_KEY=...
go run ./cmd/decisions  # :8080 (override with -addr or ADDR)
go test ./...
```

`GEMINI_API_KEY` is read only from the server process environment or the local `.env` loaded at startup; real environment variables win; the process exits immediately if it is empty. It is never sent to the browser, never put in `NEXT_PUBLIC_*`, never logged, never included in an error body.

### `POST /api/decide` (`multipart/form-data`)

| Field | Required | Notes |
| --- | --- | --- |
| `file` | yes | one binary part; `Content-Type` is the declared MIME type. Declared type and filename extension must both be supported and must agree. |
| `questions` | yes | JSON string of the questions map exactly as the API takes it (max 8 MB) |
| `resolution` | no | `low`, `medium`, `high`, `ultra_high`; default `medium`; `ultra_high` rejected for documents and video; audio has no resolution setting and rejects any explicit value |

Success 200: `{"answers": ..., "usage": ..., "elapsed_ms": ...}` — `answers` and `usage` pass through unchanged; `elapsed_ms` is measured around the upstream call only.

Every failure: `{"error":{"code":"...","message":"..."}}` with `Cache-Control: no-store`:

| Code | HTTP | When |
| --- | --- | --- |
| `invalid_questions` | 400 | count/key/type/instruction/option/level rule broken; message names the rule and the question key |
| `invalid_resolution` | 400 | bad value or not allowed for the block type |
| `bad_request` | 400 | duplicate or unknown form field |
| `blocked` | 400 | Google safety block; `message` is Google's code only (`safety`, `prohibited_content`, `blocklist`, `image_safety`, `content_blocked`) |
| `file_too_large` | 413 | over 100 MB, over 50 MB for PDF, or request body over 110 MB |
| `unsupported_media_type` | 415 | MIME not allowlisted, or declared type contradicts the extension |
| `empty_file` | 422 | zero-byte/missing file or body that did not parse as multipart |
| `rate_limited` | 429 | Google returned 429; `Retry-After` forwarded when present |
| `upstream_error` | 502 | Google 5xx/unexpected status/unparseable body; upstream body never echoed |
| `upstream_timeout` | 504 | 120 s deadline expired |
| `method_not_allowed` | 405 | not POST |
| `not_found` | 404 | unknown route |

Behavior: request body capped at 110 MB via `http.MaxBytesReader`; multipart read streaming with `r.MultipartReader()` (nothing spills to disk); 120 s upstream timeout (`http.Client` + `context.WithTimeout`); one reused client; no retries; 15 s header read timeout; graceful shutdown; `Cache-Control: no-store` on every response; no CORS headers; structured JSON logs with only `request_id`, method, status, `error_code`, `mime_type`, `byte_size`, `upstream_status`, `total_input_tokens`, `elapsed_ms` (never filename, bytes, base64, question text, answers, key); no persistence of any kind.

## Live verification — 20 Dec 2026

- **Auth header confirmed:** `x-goog-api-key` works with `POST https://generativelanguage.googleapis.com/v1beta/decisions` and `{"model":"gemini-decision-2","input":...,"questions":...}`. Direct curl returned 200 with `is_damaged.noul = 0.9963`, `total_input_tokens = 80`, `total_output_tokens = 0`.
- **Go proxy live (3 types, 1-page synthetic PDF):** HTTP 200 in `elapsed_ms = 1859`, `total_input_tokens = 1009` (text 489 + image 520); noul/choice/score answers all returned.
- **Reference UI live through Next → Go → Google:** uploaded `mini-lease.pdf`, clicked Rental agreement preset (8 questions), ran checklist: HTTP 200, `total_input_tokens = 1146`, `elapsed_ms = 1230`, all 8 results rendered (1 of 8 below the 0.70 floor).
- **Rejections through running binaries, no upstream call:** `.docx` → 415; one-option choice → 400 `invalid_questions`; 61.4 MB PDF → 413 with exact copy (*"This PDF is 61.4 MB. The limit for a PDF is 50 MB.\n\nSplit it into two PDFs and run each one separately. Nothing was uploaded."*); missing questions → 400; malformed multipart → 422; audio + resolution → 400.
- **Frontend integration checks (Chromium + production Next build):** `.docx` rejected before any network request; `.heic` with empty `File.type` accepted and sent as `Content-Type: image/heic`; zero questions disables submit with "Add at least one question."; audio payload omits `resolution`; mocked 429 shows the error view with message + `rate_limited` code + back/change buttons; mocked success renders results with elapsed/tokens.
- **Docker Compose:** both images build; stack starts; `/api/decide` through port 3000 reaches Google (200) and rejects 415; the web container has no `GEMINI_API_KEY` in its environment.

## Backend features & test coverage

All documented backend rules are implemented and covered by automated tests (`go test ./...`: **132 passing cases across 37 top-level tests**; statement coverage: `internal/api` 87.1%, `internal/decisions` 88.6%, `internal/media` 76.1%, `cmd/decisions` 45.9%), plus the live checks above. Details:

**`internal/decisions` (validation + upstream client)**
- Questions: 1,000 allowed / 1,001 rejected; 255 options/levels allowed / 256 rejected; key regex + length; all three types; missing/empty/whitespace/non-string instructions; unknown fields; noul criteria shape/optional/null/unknown field; choice criteria required/object/2–255/option-key rules (empty, leading/trailing spaces, tab/newline controls, NBSP/non-ASCII spaces, >128 chars/512 bytes, non-string descriptions); score criteria array/2–255/non-empty levels/non-string; resolution per block (image allows `ultra_high`; document/video reject it; audio rejects any; unknown values rejected).
- Upstream wire shape: POST `/v1beta/decisions`, `x-goog-api-key`, JSON content type, model, `input[0]` fields `type`/`data` (base64)/`mime_type`/`resolution` (no `inlineData`/`mimeType`), questions unchanged, answers+usage passed through unchanged, `elapsed_ms` non-negative, resolution omitted when empty, `audio/l16` gets the required RFC 2586 rate/channels parameters.
- Error mapping: safety 400 codes, `prompt_feedback` block reasons (`image_safety`, `blocklist`), 429 with `Retry-After`, 5xx/401/404/200-unparseable/200-empty-answers (never success), response body never leaked, timeout → `TimeoutError`, transport failure → `UpstreamError`.

**`internal/media`**
- 30 MIME types (document 1, image 8, audio 13, video 8), 50 MB PDF / 100 MB other caps, every extension↔MIME pair resolves (including uppercase extensions), declared-type parameters stripped, mismatch/unsupported/octet-stream/MKV rejected, exact PDF + non-PDF oversize messages.

**`internal/api`**
- `POST /api/decide` success pass-through, single upstream call, `Cache-Control: no-store`, `X-Request-Id`.
- 415 for `.docx`, `.mkv`, declared/extension mismatch, octet-stream; upstream not called.
- 413 for 61.4 MB PDF with exact copy; 110 MB body cap and 8 MB questions cap at the same code path (tested with lowered test limits); 422 for zero-byte/missing/non-multipart/malformed body.
- 400 for one-option choice, zero-questions `{}`, missing questions field, invalid JSON, empty instruction, empty/whitespace questions, invalid/oversized resolution, duplicate `file`/`questions`/`resolution`, unknown form fields; upstream not called for any of these.
- Resolution rules: video `ultra_high` rejected, image `ultra_high` allowed, video `high` and PDF `low` forwarded, audio any rejected, audio omitted upstream.
- Upstream error mapping end-to-end: 429 + `Retry-After`, blocked (plain code only, Google's verbose message not echoed), 500 with secret body not echoed, malformed 200, `prompt_feedback`; stub-decider tests for 504 timeout, blocked, rate limit, 502.
- GET → 405 with `Allow: POST`.
- Logs contain byte size, MIME type, token count, elapsed ms, request id, and none of the file text, question text, filename, key, or answers.

### Known gaps / honest caveats

- Not literally "every conceivable" edge case: body/questions caps are exercised via lowered test limits rather than allocating >110 MB / >8 MB in the test suite (the 61.4 MB PDF oversize path is tested for real); a non-PDF file above 100 MB is not allocated in tests (shares the tested cap branch).
- The 120 s timeout is tested with a shortened client timeout and a stub `TimeoutError`, not by waiting two real minutes.
- The real 429 quota response was not induced (the 429 path is tested against a fake upstream with `Retry-After`).
- No sustained concurrency/load testing (the product is one request at a time per tab by design).
- Safety-filter frequency on ordinary contracts is still unmeasured.
- JSON objects with duplicate keys collapse to the last value in Go's decoder rather than being rejected (not a PRD rule).
- The reference frontend's own estimator (`web/lib/tokens.ts`) remains byte-based/unmeasured as shipped in the zip; the measured constants below are not yet wired into it.

## Measurements — 20 Dec 2026

150 synthetic samples covering all 30 MIME types (5 per type) plus 5 PDFs were generated and sent through the Go proxy one question at a time (`scripts/gen_samples.py`, `scripts/measure_samples.mjs`). **125/150** succeeded in the first pass; the 25 failures were all bad synthetic inputs, not API limits: ImageMagick's HEIC/HEIF output was invalid (replaced with macOS `sips` HEIC/HEIF, accepted), raw `audio/l16` needs a rate parameter (proxy now sends `audio/l16; rate=8000; channels=1`, accepted), and raw `alaw`/`mulaw` needed WAV framing (accepted). The 5-file sweep for those 5 types was not re-run after the fix.

### Token constants derived

| Const | Value | Where it came from (measured 20 Dec 2026 unless noted) |
| --- | --- | --- |
| PDF page image, medium | 520 tokens/page | Docs anchor; measured exact on 1, 3, 10, 25-page PDFs |
| PDF page image, low | 266 tokens/page | Docs anchor; measured exact (`resolution=low`) |
| PDF extracted text | ≈ 1 token per 5.7 chars | 11,788-byte dense 1-page PDF: 1,976 text tokens for ~11.3k chars |
| Image per image (medium) | 529 tokens (range 527–532) | 5 sizes (0.065–6 MP) × png/jpeg/webp/gif/bmp/tiff: flat per image, not per megapixel |
| Image per image (other resolutions) | low 258 avg (256–266), high 1,089, ultra_high 2,188 (2,166–2,209) | 1,024² and 3,000×2,000 probes across all four resolutions |
| Audio | 30 tokens/sec (1,800/min) | 0.6–6 s clips across 10 formats (WAV, MP3, MP3 alias, AIFF, AAC, OGG, FLAC, M4A, Opus, WebM); short clips add ~3 tokens fixed overhead; AAC adds ~1% padding |
| Video (low & medium) | 68 tokens per started second: 63 image + 5 audio | 40 clips (8 formats × 5 durations); whole-second quantisation (0.5 s → 68, 1 s → 68, 1.5 s → 136, 3 s → 204); unchanged 10 vs 25 fps, 320×240–1280×720 |
| Video (high) | 271 tokens per started second: 266 image + 5 audio | 3 s clip → 813 non-text tokens (266/s image) |
| Question text | rough 1 token per 4 chars | approximation |

Key finding vs the PRD's assumption: **image token cost is flat per image per resolution setting, not per megapixel** (measured 0.065 MP to 6 MP all ≈529 tokens at medium), and **video cost is quantised per started second** and independent of source resolution/fps in the tested range.

### PDF measurements (5 synthetic files, medium)

| File | Pages | Bytes | Total input tokens | Image tokens | Text tokens | `elapsed_ms` |
| --- | --- | --- | --- | --- | --- | --- |
| `pdf_tiny.pdf` | 1 | 491 | 640 | 520 | 120 | 1,010 |
| `pdf_2page_lease.pdf` | 2 | 2,252 | 1,428 | 1,040 | 388 | 981 |
| `pdf_5page_medium.pdf` | 5 | 7,501 | 3,929 | 2,600 | 1,329 | 1,161 |
| `pdf_1page_dense.pdf` | 1 | 11,788 | 2,496 | 520 | 1,976 | 864 |
| `pdf_25page_text.pdf` | 25 | 34,189 | 18,314 | 13,000 | 5,314 | 1,762 |

### Per-format token averages (5 synthetic files each, medium)

- **Images:** `image/png`, `image/jpeg`, `image/webp`, `image/gif`, `image/bmp`, `image/tiff` — every format averaged **529.2** non-text tokens (min 527, max 532). `image/heic` and `image/heif` failed with the magick-generated files; valid `sips` HEIC/HEIF probes returned the same medium cost (529 with explicit medium).
- **Audio (tokens/sec avg):** `audio/wav`, `audio/mp3`, `audio/mpeg`, `audio/aiff`, `audio/ogg`, `audio/flac`, `audio/opus`, `audio/webm` = **32.0/s avg across 0.6–6 s** (30.0 at 4–6 s; short clips carry ~3 fixed tokens); `audio/aac`, `audio/m4a` = **32.9/s** (AAC padding). All are 30 tokens/s asymptotically. `audio/l16`, `audio/alaw`, `audio/mulaw` passed individual probes after the input fixes; full 5-file sweeps pending.
- **Video:** all 8 formats (`mp4`, `mpeg`, `mov`, `avi`, `webm`, `wmv`, `x-flv`, `3gpp`) produced identical counts: non-text tokens **204 for 3 s, 136 for 2 s, 68 for 1 s**, with `audio` 5 tokens per started second.

### Latency table (5 files per block type; `elapsed_ms` measured by the proxy)

| MIME | Sample | Size | Total input tokens | `elapsed_ms` |
| --- | --- | --- | --- | --- |
| `application/pdf` | `pdf_tiny.pdf` (1 page) | 491 B | 640 | 1,010 ms |
| `application/pdf` | `pdf_2page_lease.pdf` | 2,252 B | 1,428 | 981 ms |
| `application/pdf` | `pdf_5page_medium.pdf` | 7,501 B | 3,929 | 1,161 ms |
| `application/pdf` | `pdf_1page_dense.pdf` | 11,788 B | 2,496 | 864 ms |
| `application/pdf` | `pdf_25page_text.pdf` | 34,189 B | 18,314 | 1,762 ms |
| `image/png` | `small_256.png` (256²) | 1,724 B | 603 | 720 ms |
| `image/webp` | `small_512.webp` (512²) | 1,080 B | 603 | 880 ms |
| `image/jpeg` | `medium_1024.jpg` (1024²) | 383,913 B | 603 | 1,164 ms |
| `image/png` | `wide_1600x900.png` | 7,569,652 B | 601 | 2,753 ms |
| `image/jpeg` | `large_3000x2000.jpg` | 2,099,501 B | 606 | 2,045 ms |
| `audio/wav` | `0.6s.wav` | 52,998 B | 95 | 850 ms |
| `audio/mp3` | `1.2s.mp3` | 10,075 B | 116 | 609 ms |
| `audio/flac` | `2.5s.flac` | 48,452 B | 157 | 399 ms |
| `audio/m4a` | `4.0s.m4a` | 35,965 B | 209 | 654 ms |
| `audio/webm` | `6.0s.webm` | 63,546 B | 264 | 603 ms |
| `video/mp4` | `0.5s.mp4` | 19,158 B | 142 | 763 ms |
| `video/webm` | `1.0s.webm` | 33,802 B | 142 | 938 ms |
| `video/mov` | `1.5s.mov` | 33,873 B | 212 | 583 ms |
| `video/avi` | `2.0s.avi` | 51,984 B | 212 | 592 ms |
| `video/mpeg` | `3.0s.mpeg` | 86,016 B | 282 | 1,297 ms |

### Still unverified

- Full 5-file token sweep for `image/heic`, `image/heif`, `audio/l16`, `audio/alaw`, `audio/mulaw` after input fixes (individual probes accepted and matched other formats).
- How often safety filters fire on ordinary contracts.
- A Go SDK for the Decisions API is not needed; the proxy uses raw REST.
