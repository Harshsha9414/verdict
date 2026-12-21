<div align="center">

# Verdict.

**One file in. A typed answer for every question.**

A single-request checklist runner on **Gemini Decision 2** — upload one document, ask up to 1,000 closed-ended questions in one call, and get a typed answer with a confidence for each. No generated prose. Nothing stored.

[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-6E2B22?style=for-the-badge&labelColor=1C1A17)](./LICENSE)
![Go](https://img.shields.io/badge/Go-1.25-00ADD8?style=for-the-badge&logo=go&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-15-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)
![Gemini Decision 2](https://img.shields.io/badge/Gemini-Decision%202-4285F4?style=for-the-badge&logo=google&logoColor=white)

[✨ Overview](#overview) · [🧭 Architecture](#architecture) · [🚀 Quick start](#quick-start) · [🧩 Features](#features) · [🛡️ Backend](#backend-go-proxy) · [🧪 Testing](#testing) · [📊 Measurements](#measurements) · [📄 License](#license)

</div>

---

<a id="overview"></a>

## ✨ Overview

| | |
| :--- | :--- |
| 🗂️ **One file in** | PDF, image, audio or video — 30 MIME types, 50 MB PDF cap, 100 MB for everything else |
| 🧭 **1 to 1,000 questions** | Yes/no (`noul`), single choice (`choice`), rubric score (`score`) — plus a tick-all compiler |
| ⚡ **One request** | All answers return together with per-option probabilities, confidence, token usage and measured `elapsed_ms` |
| 🔐 **Nothing stored** | The API key lives only in the Go proxy. No database, no disk, no cache, no accounts |
| 📊 **Measured, not guessed** | Real calls over 150 synthetic samples across all 30 MIME types — constants and latency tables below |

The spec lives in [`verdict-prd-2762b29c.md`](./verdict-prd-2762b29c.md).

### What was built in this repository

- **Go proxy** (`cmd/decisions`, `internal/`) — request validation, 30-type MIME allowlist, streaming multipart handling, upstream client, and the **error-mapping layer** (`internal/api/errors.go`, `internal/api/handler.go`).
- **Test suite** — 133 Go test cases covering every documented validation limit, MIME rule, upstream error path, logging hygiene, and body cap.
- **Measurements** — the synthetic sample generator, live measurement runner, and the token/latency tables below.
- **Frontend** (`web/`) — the three-screen Next.js app, wired to the Go proxy through the same-origin `/api/decide` route.

---

<a id="architecture"></a>

## 🧭 Architecture

```mermaid
flowchart LR
    U["🧑‍💻 Browser<br/>Next.js UI"] -->|"multipart POST /api/decide"| R["Next route handler<br/>same origin · streams only"]
    R -->|"PROXY_URL"| P["Go proxy<br/>validates · holds key"]
    P -->|"one request · 120 s timeout"| G["Gemini Decision API<br/>gemini-decision-2"]
    G -->|"answers + usage"| P
    P -->|"answers · usage · elapsed_ms"| R
    R --> U
    P -. "no database · no disk · no cache" .- S[("🔒 nothing stored")]
```

> **Three properties matter.** The key never reaches the browser. No file content is written anywhere. One submit is exactly one upstream request.

- **Frontend** — `web/` · Next.js App Router, Tailwind, Radix primitives, editorial serif + system sans. Three screens: Document → Questions → Answers.
- **Backend** — root Go module `decisions-checklist` · `net/http` only, stdlib only. Type allowlist, validation, upstream call, error mapping.
- **Same origin** — the browser only ever sees port `3000`; `/api/decide` forwards to the proxy (`PROXY_URL`) server-side.

---

<a id="quick-start"></a>

## 🚀 Quick start

**Prerequisites:** Go 1.25+ · Node 22+ · a Gemini API key (free tier works).

### Local development

```sh
# 1. Configure the key (gitignored)
cp .env.example .env          # set GEMINI_API_KEY=...

# 2. Terminal 1 — Go proxy (127.0.0.1:8080, reads .env automatically)
go run ./cmd/decisions

# 3. Terminal 2 — Next.js frontend (:3000)
cd web && npm ci && npm run dev
```

Open **http://localhost:3000**.

The Go proxy binds loopback by default because it has no authentication of its own; Docker Compose sets `ADDR=":8080"` on its private network. In production, set `PROXY_URL` on the Next.js process (Compose already sets `http://proxy:8080`). `npm run lint` in `web/` runs `tsc --noEmit`.

### Docker Compose

```sh
docker compose up --build     # http://localhost:3000
docker compose down
```

- Only the `web` service publishes a port (`3000`). The proxy is reachable only on the Compose network at `proxy:8080`.
- The API key is passed **only** to the proxy container; the web container has no key in its environment.
- Same origin, health-checked startup, no CORS wildcard anywhere.

---

<a id="features"></a>

## 🧩 Features

| | |
| :--- | :--- |
| 📤 **Upload** | Drop or browse; MIME allowlist with extension fallback (Safari `.heic` with empty `File.type` works); 50 MB PDF / 100 MB other caps; exact rejection & oversize copy; **measured** token estimate (real PDF page count + audio/video duration) with the percentage shown against the **240,000 hard-stop limit**, 150k warn and 240k hard stop; Medium/Low resolution toggle for PDFs; **Try the sample lease** loads the bundled `sample-lease.pdf` with the rental preset so the demo can actually run |
| 🧱 **Question builder** | Three question types as rows with editable type chips and derived keys; auto-growing instructions; options for choice sent with their labels as descriptions; ordered 0-indexed score levels; **Pick one / Tick all that apply** toggle with live compiled count; inline row validation plus a rail warning with a direct fix; count vs 1,000; sticky summary rail with Est. tokens; **Keys sent** tucked into a disclosure; confirm dialog before a preset replaces edited rows |
| 📋 **Presets** | Three loadable, fully editable presets — see below |
| 📈 **Answers** | One row per compiled answer, in order; yes/no with likelihood + confidence; choice with winner + stacked distribution strip + expandable option list; score with winner level, full description, expected score and per-level bars; each tick-all option is its own row; summary cards for answers, average confidence and answers below **0.70**; low rows get a Review pill and oxblood meter; **Copy JSON** (clipboard failures handled); loading skeleton, error and empty states |
| 🔌 **Backend** | Streaming multipart validation, 120 s timeout, no retries, no storage, metadata-only logs, structured error mapping — see [Backend](#backend-go-proxy) |
| 🚪 **Request guard** | `/api/decide` rejects cross-site requests (`403 forbidden_origin`), requires `PROXY_URL` in production (`500 misconfigured` if missing), and aborts the browser fetch at 130 s |
| 🎨 **Design** | Warm paper `#F6F2EA`, card `#FBF9F4`, ink `#1C1A17`, oxblood accent `#6E2B22` used only for meaning (focus, warnings, low confidence); editorial serif headings and answers, system sans UI, mono figures; pill stepper with Answers locked until a run exists; 14px cards with hairline borders and a soft shadow; sticky rail collapsing under 900px; 600ms screen rise and staggered result rows |

### Presets

| Preset | Rows | Compiled questions |
| :--- | :---: | :---: |
| 🏠 Rental agreement | 5 | 8 |
| 💼 Job offer | 4 | 4 |
| 🛡️ Insurance policy | 3 | 3 |

> The free-tier disclosure banner is intentionally **not** shown in the frontend UI. This project was tested on the free tier — don't upload confidential material with a free-tier key; use a paid key for client work.

### Frontend implementation notes

- **Token estimator** (`web/lib/tokens.ts`): counts real PDF page objects from the file bytes (falling back to the page-tree `/Count` and then file size), reads audio/video duration from metadata, and applies the measured constants below. Within **6%** on all five test PDFs.
- **Choice questions** send each option's label as its criteria description; empty options and empty score levels are blocked before submit.
- **Same-origin guard**: `/api/decide` rejects cross-site requests (`403 forbidden_origin`) and returns `500 misconfigured` in production if `PROXY_URL` is missing.
- **Resilience**: browser fetch aborts after 130 s with a clear message, non-JSON failures are surfaced instead of hanging, and a rejected clipboard write shows `Copy failed`.
- **Compile to the proxy**: file parts carry the resolved MIME type, audio omits `resolution`, and the estimate-vs-actual token ratio is logged as a number only.

---

<a id="backend-go-proxy"></a>

## 🛡️ Backend (Go proxy)

```sh
go test ./...                 # 133 passing cases across 37 top-level tests
go run ./cmd/decisions        # 127.0.0.1:8080 by default (override with -addr or ADDR)
```

The proxy binds loopback by default because it has no authentication of its own; Docker Compose sets `ADDR=":8080"` on its private network.

`GEMINI_API_KEY` (environment or `.env`) is read only by the server process. The process exits immediately if it is empty; the key is never sent to the browser, never logged, never echoed in errors.

### `POST /api/decide` · `multipart/form-data`

| Field | Required | Notes |
| :--- | :---: | :--- |
| `file` | ✅ | One binary part. Declared `Content-Type` and filename extension must both be supported **and agree** |
| `questions` | ✅ | JSON string of the questions map exactly as the API takes it (max 8 MB) |
| `resolution` | — | `low` · `medium` · `high` · `ultra_high`; default `medium`; `ultra_high` rejected for documents & video; audio rejects any explicit value |

**Success `200`** — `answers` and `usage` pass through untouched; `elapsed_ms` is measured around the upstream call only:

```json
{ "answers": { "...": "..." }, "usage": { "...": "..." }, "elapsed_ms": 1230 }
```

**Failure shape** — every error, no upstream body ever echoed:

```json
{ "error": { "code": "invalid_questions", "message": "question \"pick_one\": choice criteria must contain between 2 and 255 options (got 1)" } }
```

| Code | HTTP | When |
| :--- | :---: | :--- |
| `invalid_questions` | 400 | count · key · type · instruction · option · level rules |
| `invalid_resolution` | 400 | bad value or not allowed for the block type |
| `bad_request` | 400 | duplicate or unknown form field |
| `blocked` | 400 | Google safety block; message is Google's code only |
| `upstream_rejected` | 400 | Google rejected the request (e.g. input over the 262,144-token window); nothing stored |
| `file_too_large` | 413 | over 100 MB / 50 MB PDF / 110 MB request body |
| `unsupported_media_type` | 415 | MIME not allowlisted or type contradicts extension |
| `empty_file` | 422 | zero-byte / missing file or malformed multipart |
| `rate_limited` | 429 | Google 429; `Retry-After` forwarded when present |
| `upstream_error` | 502 | Google 5xx / unexpected / unparseable reply |
| `upstream_timeout` | 504 | 120 s deadline expired |
| `method_not_allowed` | 405 | not POST |
| `not_found` | 404 | unknown route |

> The Next.js forwarder adds `forbidden_origin` (403) for cross-site requests and `misconfigured` (500) when `PROXY_URL` is not set in production.

> **Privacy by construction** — 110 MB body cap, streaming multipart reader (nothing spills to disk), no temp files, no cache, `Cache-Control: no-store` on every response, no CORS headers. Logs carry only `request_id`, method, status, `error_code`, `mime_type`, `byte_size`, `upstream_status`, `total_input_tokens`, `elapsed_ms`.

<details>
<summary><strong>📦 Repository layout</strong></summary>

```text
verdict/
├── cmd/decisions/            entrypoint: env loading, server, /healthz, shutdown
├── internal/
│   ├── api/                  POST /api/decide handler · error codes & status map
│   ├── media/                30-type MIME allowlist · caps · extension table
│   └── decisions/            wire types · question validation · upstream client
├── web/                      Next.js app (App Router · Tailwind · Radix)
│   ├── app/                  document · questions · answers · api/decide forwarder
│   ├── components/           shell · confirm-dialog · question-row · verdict-rows · ui primitives
│   ├── lib/                  files · compile · results · tokens · store · presets
│   └── public/               sample-lease.pdf (bundled sample document)
├── scripts/                  synthetic sample generator · live measurement tool
├── Dockerfile                Go proxy image
├── docker-compose.yml        proxy + web (only port 3000 published)
└── LICENSE                   Apache License 2.0
```

</details>

---

<a id="testing"></a>

## 🧪 Testing

`go test ./...` — **133 passing cases (37 top-level tests)**.

| Package | Statement coverage | Highlights |
| :--- | :---: | :--- |
| `internal/api` | **87.3%** | success passthrough · 415/413/422/400/405 paths · duplicate & unknown fields · resolution rules · error mapping (incl. upstream 400 → `upstream_rejected`) · logs contain no content |
| `internal/decisions` | **88.6%** | question/option/level/key rules · wire shape · error mapping · timeout · transport failure |
| `internal/media` | **76.1%** | every extension↔MIME pair · caps · oversize copy · declared-type check |
| `cmd/decisions` | **45.9%** | env file loader · `envOr` · `/healthz` methods |

**Live verification (20 Dec 2026)**

- ✅ `x-goog-api-key` auth confirmed against `POST /v1beta/decisions` with `gemini-decision-2`
- ✅ Go proxy → 200 on a 1-page synthetic PDF with all three answer types (`1009` tokens, `elapsed_ms = 1859`)
- ✅ UI → Next → Go → Google: Rental agreement preset live → 8 typed answers, `1146` tokens, `1230 ms`
- ✅ `.docx` → 415 (before upstream) · one-option choice → 400 · 61.4 MB PDF → 413 exact copy · missing questions → 400 · malformed multipart → 422
- ✅ `.heic` with empty `File.type` accepted and sent as `image/heic`; audio omits `resolution`
- ✅ Token estimator: 25-page PDF estimated **18,698** vs measured **18,314** (+2.1%) — all five test PDFs within 6%
- ✅ Cross-site POST → `403 forbidden_origin`; production without `PROXY_URL` → `500 misconfigured` JSON; choice criteria carry option labels
- ✅ Docker Compose live: `http://localhost:3000` → 200, `.docx` → 415, no API key in the web container

<details>
<summary><strong>🔎 Known gaps & caveats</strong></summary>

- Not literally every conceivable input: 110 MB / 8 MB caps are exercised with lowered test limits (61.4 MB PDF oversize is tested for real); a non-PDF file above 100 MB isn't allocated in tests (same code branch).
- The 120 s timeout is validated with a shortened client timeout + stub `TimeoutError`, not by waiting two real minutes.
- Real quota 429 wasn't induced; the mapping is tested against a fake upstream with `Retry-After`.
- No sustained concurrency/load testing — the product is one request at a time per tab by design.
- In JSON question objects, duplicate keys collapse to the last value (Go decoder behavior), rather than being rejected.
- The PDF estimator's text term uses 1 token per 6 file bytes (fitted to the synthetic PDFs); scanned PDFs or unusual layouts may drift — the real/estimated ratio is logged as a number after each run.
- The frontend reads PDF page counts from raw page objects/`/Count` and media durations from browser metadata; when that fails it falls back to the byte estimate shown in the UI note.
- Full 5-file token sweep for `image/heic`, `image/heif`, `audio/l16`, `audio/alaw`, `audio/mulaw` after input fixes: individual probes passed, sweep not re-run.

</details>

---

<a id="measurements"></a>

## 📊 Measurements

Real calls on **20 Dec 2026**: 150 synthetic samples covering all 30 MIME types (5 files per type) + 5 PDFs, sent through the Go proxy one question at a time (`scripts/gen_samples.py`, `scripts/measure_samples.mjs`). **125/150** succeeded in the first pass; the 25 failures were malformed synthetic inputs (ImageMagick HEIC/HEIF, raw `audio/l16`, raw `alaw`/`mulaw`) — fixed inputs were accepted on individual probes.

All constants below live in `web/lib/tokens.ts` with their origin and date, and the frontend estimator uses them: PDF image tokens × real page count + text tokens from file bytes, flat per-image tokens by resolution, audio/video from measured duration.

### Key token constants

| Const | Value | Source |
| :--- | :--- | :--- |
| PDF page image · medium | **520** tokens/page | Docs anchor + measured exact on 1, 3, 10, 25-page PDFs |
| PDF page image · low | **266** tokens/page | Docs anchor + measured exact |
| PDF extracted text | ≈ 1 token per **6 PDF bytes** (≈ 1 token / 5.7 chars) | 11,788 B dense 1-page PDF → 1,976 text tokens |
| Image per image · medium | **529** tokens (527–532) | Flat across 0.065–6 MP and 6 formats (`png`, `jpeg`, `webp`, `gif`, `bmp`, `tiff`) |
| Image per image · other | low **258** · high **1,089** · ultra_high **2,188** | Probes at 1,024² and 3,000×2,000 |
| Audio | **30 tokens/sec** (1,800/min) | 0.6–6 s clips across 10 formats; short clips add ~3 fixed tokens, AAC ~1% padding |
| Video · low/medium | **68 tokens per started second** (63 image + 5 audio) | 8 formats × 5 durations; whole-second quantisation; unchanged 10–25 fps, 320×240–1280×720 |
| Video · high | **271 tokens per started second** (266 + 5) | 3 s clip → 813 non-text tokens |

> 💡 **Key finding vs the PRD assumption:** image cost is flat per image per resolution, **not** per megapixel; video cost is quantised per started second and independent of source resolution/fps in the tested range.

<details>
<summary><strong>📄 PDF matrix — 5 synthetic files, medium resolution (measured vs estimator)</strong></summary>

| File | Pages | Bytes | Actual tokens | Image | Text | Estimator | Δ | `elapsed_ms` |
| :--- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `pdf_tiny.pdf` | 1 | 491 | 640 | 520 | 120 | 602 | −5.9% | 1,010 |
| `pdf_2page_lease.pdf` | 2 | 2,252 | 1,428 | 1,040 | 388 | 1,415 | −0.9% | 981 |
| `pdf_5page_medium.pdf` | 5 | 7,501 | 3,929 | 2,600 | 1,329 | 3,850 | −2.0% | 1,161 |
| `pdf_1page_dense.pdf` | 1 | 11,788 | 2,496 | 520 | 1,976 | 2,485 | −0.4% | 864 |
| `pdf_25page_text.pdf` | 25 | 34,189 | 18,314 | 13,000 | 5,314 | 18,698 | +2.1% | 1,762 |

Estimator formula: `pages × 520` (medium) + `round(file bytes / 6)`. Real page counts are read from the PDF bytes on file selection.

</details>

<details>
<summary><strong>🎞️ Per-format token averages — 5 files each, medium</strong></summary>

- **Images (non-text tokens):** `image/png`, `image/jpeg`, `image/webp`, `image/gif`, `image/bmp`, `image/tiff` → **529.2 avg** (min 527, max 532). `image/heic` / `image/heif` failed with the magick files; valid `sips` HEIC/HEIF probes matched at medium.
- **Audio (tokens/sec avg):** `wav`, `mp3`, `mpeg`, `aiff`, `ogg`, `flac`, `opus`, `webm` → **32.0/s** across 0.6–6 s (30.0/s at 4–6 s); `aac` & `m4a` → **32.9/s** (AAC padding). `l16`, `alaw`, `mulaw` accepted after proper framing/rate params.
- **Video:** `mp4`, `mpeg`, `mov`, `avi`, `webm`, `wmv`, `x-flv`, `3gpp` → identical counts: non-text **204** (3 s), **136** (2 s), **68** (1 s); audio **5 tokens per started second**.

</details>

<details>
<summary><strong>⏱️ Latency table — 5 files per block type (<code>elapsed_ms</code> measured by the proxy)</strong></summary>

| MIME | Sample | Size | Input tokens | `elapsed_ms` |
| :--- | :--- | ---: | ---: | ---: |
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

</details>

---

<a id="license"></a>

## 📄 License

Licensed under the **[Apache License, Version 2.0](./LICENSE)**.

```text
Copyright 2026 Harshsha9414
```

<div align="center">

**Built for one job: one file in, a typed answer with a confidence for every question.**

</div>
