# Verdict web app

The frontend for the Decisions API checklist runner: upload one file, write a list of closed-ended questions, and get one typed answer per question from a single call.

Three screens, no accounts, nothing stored.

## Run it

The API key lives only in the Go proxy at the repository root. Start that first (from the repo root):

```bash
go run ./cmd/decisions          # http://localhost:8080, reads the API key from .env
```

Then run this app:

```bash
npm ci
npm run dev                     # http://localhost:3000
```

`/api/decide` is a same-origin route handler that streams the multipart request to the Go proxy. `PROXY_URL` defaults to `http://127.0.0.1:8080` in development and **must be set in production** (Compose sets `http://proxy:8080`); if it is missing the route answers `500 misconfigured` instead of pretending the upstream is down. Cross-site requests are rejected with `403 forbidden_origin`. There is no API key in this app and no client-side call to Google.

Production build:

```bash
npm run build
PROXY_URL=http://127.0.0.1:8080 npm start   # http://localhost:3000
```

Or from the repository root: `docker compose up --build` (only port 3000 is published; Compose routes to the Go proxy over the private network).

## What is implemented

- **Upload.** Drag or browse, MIME allowlist with an extension fallback (so a `.heic` from Safari is accepted when `File.type` is empty), the 50 MB PDF cap and the 100 MB cap for everything else, the exact rejection copy, a measured token estimate against the 262,144 window (real PDF page count and audio/video duration read on selection, with the constants measured against `gemini-decision-2`), the 150,000 warning and the 240,000 hard stop, and a resolution toggle for PDFs.
- **Question builder.** Three types as rows, auto-growing instruction fields, options for single choice, ordered levels for rubric score, the Pick one / Tick all that apply toggle with the line that says how many questions it compiles to, live validation with the reason next to the button, a running count against the 1,000 limit, and the exact keys that will be sent.
- **Results.** One row per question in the order written. Yes/no shows the answer, the probability behind it and the confidence. Single choice shows the winner, a stacked distribution strip and the full option list. Rubric score shows the level it landed on, the expected score and the per-level bars. A tick-all group renders back as one list, not four unrelated rows. Confidence is a thin bar and a number, with one shared floor (0.70) marking the low ones.
- **States.** Loading (with a live elapsed counter and skeleton rows), empty, error, and a rejected-file state.

## Integration notes

- The frontend keeps the file in memory for the submit call; the question rows and last run snapshot live in `sessionStorage` so a reload does not lose the results screen.
- On submit, the file part is sent with the resolved MIME type (so Safari/Windows quirks are fixed before the proxy sees them), `resolution` is omitted for audio, and the token-estimate ratio is logged as a number only. The fetch aborts after 130 seconds with a clear message.
- The token estimator measures PDF pages from the file bytes (with `/Count` and byte-size fallbacks) and audio/video duration from metadata, then applies the measured constants in `lib/tokens.ts`; it lands within 6% on the five test PDFs and falls back to a byte estimate with an explicit UI note when metadata can't be read.
- Choice questions send each option's label as its criteria description; empty options and empty score levels are rejected before submit.
- Clipboard failure on **Copy JSON** is caught and shown as `Copy failed`.

## Layout

```
app/
  page.tsx              upload
  questions/page.tsx    builder
  results/page.tsx      results, loading, empty and error states
  api/decide/route.ts   same-origin forwarder to the Go proxy
components/
  shell.tsx             header, step rail, footer
  question-row.tsx      one builder row
  verdict-rows.tsx      one results row
  ui/                   shadcn/ui primitives (button, input, select, toggle-group)
lib/
  files.ts              MIME allowlist, extension table, size caps, rejection copy
  tokens.ts             the estimator and its constants
  compile.ts            rows to questions map, keys, validation
  results.ts            response to view models, confidence floor
  store.tsx             app state, submit
  presets.ts            rental agreement, job offer, insurance policy
public/fonts/           Inter
```

## Design notes

- Near-white paper (`#FAFAF7`), ink (`#16161A`), one accent (a burnt ochre `#8F4E12`) used only where the user has to pay attention: the current step, a rejected file, and an answer below the confidence floor.
- Hairline rules instead of shadows or cards on cards, a single 6px radius, no gradients, no icons where a word works.
- Inter, tight heading tracking, small uppercase field labels, tabular numbers for every figure that can be compared.
- Confidence is a 2px bar plus a number. It is data, not a score to celebrate, so nothing turns green and nothing gets a badge.
