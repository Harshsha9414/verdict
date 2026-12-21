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

- **Upload.** Drag or browse, MIME allowlist with an extension fallback (so a `.heic` from Safari is accepted when `File.type` is empty), the 50 MB PDF cap and the 100 MB cap for everything else, the exact rejection copy, a measured token estimate with the percentage shown against the 240,000 hard-stop limit (real PDF page count and audio/video duration read on selection, with the constants measured against `gemini-decision-2`), the 150,000 warning and the 240,000 hard stop, a resolution toggle for PDFs, and a **Try the sample lease** button that loads the bundled `public/sample-lease.pdf` with the rental preset.
- **Question builder.** Three types as rows, type chips, auto-growing instruction fields, options for single choice, ordered levels for rubric score, the Pick one / Tick all that apply toggle with the line that says how many questions it compiles to, inline row validation plus a rail warning with a direct fix, a confirm dialog before a preset replaces edited rows, a sticky count rail against the 1,000 limit, and the exact keys tucked into a **Keys sent** disclosure.
- **Results.** One row per compiled answer in the order written. Yes/no shows the answer, the probability behind it and the confidence. Single choice shows the winner, a stacked distribution strip and the full option list. Rubric score shows the winner level, its full description, the expected score and the per-level bars. Each option of a tick-all row is its own answer row. Summary cards show answers returned, average confidence and answers below the 0.70 floor; low rows get a Review pill and an oxblood meter. Confidence is one percentage plus a meter.
- **States.** Loading (with a live elapsed counter and skeleton rows), empty, error, and a rejected-file state.

## Integration notes

- The frontend keeps the file in memory for the submit call; the question rows and last run snapshot live in `sessionStorage` so a reload does not lose the results screen.
- Selecting a new document (or removing the file) clears the question rows, preset and last run, so sample or preset questions never carry into a different upload. Changing resolution keeps the questions.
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
  shell.tsx             sticky header with pill stepper, footer
  confirm-dialog.tsx    replace-edits confirmation modal
  question-row.tsx      one builder row
  verdict-rows.tsx      one results row with confidence meter
  ui/                   shadcn/ui primitives (button, input, select, toggle-group)
lib/
  files.ts              MIME allowlist, extension table, size caps, rejection copy
  tokens.ts             the estimator and its constants
  compile.ts            rows to questions map, keys, validation
  results.ts            response to view models, confidence floor, summary
  store.tsx             app state, dirty tracking, submit
  presets.ts            rental agreement, job offer, insurance policy
public/
  sample-lease.pdf      bundled sample document for the demo button
```

## Design notes

- Warm paper (`#F6F2EA`), card (`#FBF9F4`), ink (`#1C1A17`), and one oxblood accent (`#6E2B22`) used only for meaning: focus, warnings, low confidence.
- Editorial serif headings and answers with system sans UI and mono figures; small uppercase eyebrows and field labels.
- Pill stepper in a sticky header with Answers locked until a run exists. Sticky summary rail collapses to one column under 900px; the results grid collapses under 700px.
- 14px card radius, 18px drop zone, hairline borders, a soft card shadow, a subtle hatch in the drop zone, no decorative gradients.
- Quiet confidence display: one percentage plus a hairline meter per answer, no raw 0.93 duplicate. A low row gets a Review pill and oxblood meter.
- Motion: a 600ms rise per screen and staggered result rows; reduced-motion preference turns both off.
