# One file in, a typed answer per question

Spec v1, 20 Dec 2026

The product spec for a checklist runner built on Gemini Decision 2. Written to be handed to a coding agent: every field name, MIME type, limit and error case is stated, and anything I could not verify is marked as unverified rather than filled in.

## The product

A user uploads one file and writes a list of questions about it. The app sends the file and every question to Gemini Decision 2 in a single request, and shows a typed answer with a confidence for each question. Nothing is generated as text, because the model produces zero output tokens.

One line: one file in, a typed answer with a confidence for every question you ask.

|  |  |
| --- | --- |
| **Model** | gemini-decision-2 |
| **Endpoint** | POST /v1beta/decisions |
| **Context** | 262,144 input tokens, 0 output tokens |
| **Questions** | 1 to 1,000 per request |
| **Price** | $0.10 per 1M input tokens, $0 output |
| **Free tier** | 200 requests/min, 50,000 tokens/min, 10,000 requests/day |

Paid Tier 1 raises that to 4,500 requests a minute, 3 million tokens a minute and 150,000 requests a day. The free tier is free because Google uses what you upload to improve its products; the paid tier is not. That difference drives a required disclosure further down.

## What it is not

- Not a summarizer. There is no generated prose anywhere in the product, and no explanation of why an answer came out the way it did. The model cannot produce one: it returns numbers and option IDs.
- Not a converter. A DOCX, XLSX, PPTX, CSV, TXT or ZIP is rejected before upload. There is no server-side conversion step, now or later.
- Not a document store. No file, question or answer is written to disk or a database. The bytes exist in memory for one request and are dropped when it ends.
- Not a chat. One upload, one answer set. A follow-up question means a second upload, because the API has no conversation history.
- Not multi-file. One request carries one file.

## The user and the job

The user is holding a document they have to understand and do not want to read end to end. A tenant with a 40 page rental agreement. A candidate with an offer letter. A buyer with an insurance policy. An analyst with an invoice.

The job is the same every time: there are ten or twenty specific things I need to know about this document, and finding them takes an hour. A person who already knows which questions to ask gets every answer in one pass, each with a confidence that says how far to trust it.

That is the only reason this product can exist. The questions are known in advance, closed-ended, and answerable from the file. The moment a question needs an open-ended answer, or needs the reasoning explained, this API is the wrong tool and the product should not pretend otherwise.

## Scope

In scope for v1:

- One file per request: PDF, image, audio or video, from the exact list below.
- A question builder for the three question types, with the API limits enforced in the UI.
- Three preset checklists (rental agreement, job offer, insurance policy) that load into the builder and stay editable.
- One proxy call per submit. Typed answers with per-question confidence, per-option probabilities, token usage and measured elapsed time.
- A visible free-tier disclosure before the file is sent.
- A client-side token estimate with a hard stop above the context limit.

Out of scope, deliberately:

- Conversion of any file type.
- Multiple files in one request.
- Accounts, sign-in, saved history, sharing a result.
- Streaming. The documented method returns one JSON body; there is no streaming form of it.
- Explanations, highlights, page citations, or "show me where it says that". The response carries no source spans.
- Batch API, context caching, Flex or Priority inference. The model supports none of them.
- Server-side storage of any kind, including a cache keyed by file hash.

> **The one piece of server work that cannot be skipped**
>
> The API key cannot live in the browser. Anything the browser can read, a user can read, and a leaked key on a public tool burns the quota and the bill. So there is a thin proxy: it holds the key, forwards one request, returns the answer, and keeps nothing. That is the whole server. No database, no queue, no accounts.

## Repositories

Two builds, one repo or two, your call. Go module `decisions-checklist` for the proxy, and a Next.js app in `web/`. Set the module path to whatever your repo path is when you create it. Nothing else is needed: no Docker Compose, no migrations, no ORM.

Every fact in this document marked as verified was read from Google's Decisions API guide, its API reference and its rate-limit page on Sun 20 Dec 2026. [Decisions API guide](https://aistudio.google.com/docs/decisions-api), [API reference](https://aistudio.google.com/api-reference/decisions), [Gemini Decision 2](https://aistudio.google.com/docs/models/gemini-decision-2), [Rate limits](https://aistudio.google.com/docs/rate-limits). Anything I could not verify is listed in its own section at the end, marked unverified.

## Files the API accepts

The API takes content blocks, not files with extensions. The block type decides which MIME types are legal, and the MIME type must be the real format: the API rejects `application/octet-stream` and content that does not match the block.

|  |  |  |
| --- | --- | --- |
| document | application/pdf only. This is the block to use for every PDF. | 50 MB inline |
| image | image/png, image/jpeg, image/webp, image/heic, image/heif, image/gif, image/bmp, image/tiff. Takes an optional resolution of low, medium, high or ultra_high. | 8 types |
| audio | audio/wav, audio/mp3, audio/mpeg, audio/aiff, audio/aac, audio/ogg, audio/flac, audio/m4a, audio/opus, audio/webm, audio/l16, audio/alaw, audio/mulaw. No resolution setting. | 13 types |
| video | video/mp4, video/mpeg, video/mov, video/avi, video/webm, video/wmv, video/x-flv, video/3gpp. Resolution low, medium or high only: ultra_high on a video or PDF returns HTTP 400. | 8 types |

Inline base64 data is capped at 100 MB per request, and 50 MB for a PDF. A public or signed HTTPS URL is capped at 15 MB per external URL, which is not useful here because the file comes from the user's machine. There is no Files API step in v1: everything goes inline.

> **Everything else is rejected in the browser**
>
> DOCX, XLSX, PPTX, CSV, TXT, HTML, MD, ZIP and source files. MKV too: `video/x-matroska` is not on the list even though it is video. The rejection happens before any network request, so nothing is uploaded and nothing is billed.

## Browser MIME detection

`File.type` is empty or wrong for several accepted types. Safari reports no type for `.heic`. Chrome on Windows reports `video/x-matroska` for `.mkv` and sometimes an empty string for `.mov`. Do not trust `File.type` on its own.

Keep a table from extension to MIME type in the client. Use `File.type` when it is non-empty and in the allowlist; otherwise fall back to the extension. If both miss, reject. The server repeats the check on the multipart part's Content-Type and rejects a mismatch between the declared type and the extension, because the browser is not the only thing that can call the endpoint.

## The rejection message

Use this copy, in full. It names what is supported, so the user can convert once instead of guessing.

**Rejection copy, exact**

```
This file type isn't supported.

Decisions takes PDF, PNG, JPEG, WebP, HEIC, HEIF, GIF, BMP and TIFF images,
WAV, MP3, M4A, AAC, OGG, FLAC, Opus, AIFF and WebM audio, and
MP4, MOV, WebM, AVI, MPEG, WMV and 3GPP video.

Convert the file to one of those and try again. Nothing was uploaded.
```

For an oversized file, keep the same shape and change the first line: name the file's actual size and the cap for its type.

**Oversize copy**

```
This PDF is 61.4 MB. The limit for a PDF is 50 MB.

Split it into two PDFs and run each one separately. Nothing was uploaded.
```

## Questions

Every request carries a map of questions. Keys are yours and the answer comes back under the same key. The model never sees the key, so the instruction has to be a complete question on its own. An instruction that says "the above" or refers to a key will not be understood.

The three question types

|  | 1 noul | 2 choice | 3 score |
| --- | --- | --- | --- |
| Asks | Whether a statement holds | One option from a fixed list | A rating on an ordered rubric |
| criteria | Optional object with true_description and false_description | Required map of 2 to 255 option IDs to descriptions | Required array of 2 to 255 non-empty levels, lowest first |
| Returns | noul, confidence | choice, probabilities, confidence | score, probabilities, legend, confidence |
| confidence is | max(noul, 1 - noul), so 0.5 to 1.0 | the winning option probability, 1/n to 1.0 | spread-aware 0 to 1; tighter clustering scores higher |
| Use it for | one checkbox | one answer from a fixed set | how bad, how urgent, how risky |

Hard limits, enforced in the builder and again in the proxy:

- Questions per request: 1 to 1,000, bounded by the context window.
- Options per choice question: 2 to 255.
- Levels per score question: 2 to 255 non-empty strings. Google recommends 2 to 10; the builder caps at 10.
- Question key: 1 to 64 characters matching [A-Za-z0-9_-]+.
- Option key: 1 to 128 characters, up to 512 UTF-8 bytes. Internal ASCII spaces are allowed. No leading or trailing space, no control characters, no non-ASCII spaces.
- Context window: 262,144 tokens across the shared input and all questions.
- Question instructions: text only. No media inside a question.

## Question type 1

`noul` returns the calibrated probability that the answer is yes. Decision 2 covers the full 0 to 1 range, so a parser must not clamp to 0.01 to 0.99 the way Decision 1 did. Confidence is `max(noul, 1 - noul)`, which means it never goes below 0.5: a confidence of 0.52 does not mean "52% sure the answer is yes", it means "52% sure of whichever answer this is". Read `noul` for the answer and `confidence` for how much to trust it.

Phrase the question positively and compute the negative in code. Ask "Does the agreement have a lock-in period?" and treat `noul < 0.5` as no, rather than asking "Does it have no lock-in?". Use `criteria` when the question could be read two ways; it is the difference between a useful probability and a coin flip on an ambiguous clause.

**Request**

```json
"has_lock_in": {
  "type": "noul",
  "instructions": "Does this agreement lock the tenant in for a fixed minimum term before they can end it?",
  "criteria": {
    "true_description": "A minimum term, lock-in period or fixed notice window that stops the tenant leaving early.",
    "false_description": "The tenant can end the agreement at any time on ordinary notice."
  }
}
```

**Answer**

```json
{ "type": "noul", "noul": 0.93, "confidence": 0.93 }
```

Render that as: Yes, 93% likely, confidence 93%.

## Question type 2

`choice` takes a map from option ID to a description of when that option applies. Use an empty string as the description when the ID speaks for itself. It returns the winning option ID, a probability for every option summing to 1, and confidence equal to the winning probability.

The API sorts option keys alphabetically in UTF-8 byte order before evaluating, and an exact tie goes to the alphabetically first key. Never use positional keys such as `none_of_the_above` or `option_1`, because alphabetical order puts them somewhere you did not intend. Use descriptive keys, and give the catch-all a key like `unclear`.

**Request**

```json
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
}
```

**Answer**

```json
{
  "type": "choice",
  "choice": "thirty_to_sixty_days",
  "probabilities": {
    "none": 0.01,
    "over_sixty_days": 0.06,
    "thirty_to_sixty_days": 0.88,
    "unclear": 0.03,
    "under_30_days": 0.02
  },
  "confidence": 0.88
}
```

> **A choice question always distributes probability**
>
> Even when none of the options fits, the probabilities sum to 1 across the options you gave it. Low confidence is the only signal that none fit, which is why the confidence number cannot be hidden in the results UI.

## Question type 3

`score` takes an array of level descriptions ordered from lowest to highest, indexed from 0. The returned `score` is the probability-weighted average of the level indices, so it lands between levels: 2.41 on a 0 to 3 scale means the mass sits mostly on level 2 with some on 3. `legend` maps each index back to its description, and `probabilities` gives the mass on every level.

Keep the scale linear. Levels of 1, 10 and 100 would skew the average, because the model averages indices, not your numbers. Make adjacent levels clearly distinct, or the distribution smears across them and the score means nothing.

Decision 2's `confidence` for a score question is spread-aware: high when the mass sits on one level or on neighbours, low when it splits across distant levels. Do not recompute it as `max(probabilities)`; that is Decision 1's behaviour and it loses exactly the information you want.

**Request**

```json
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
```

**Answer**

```json
{
  "type": "score",
  "score": 2.41,
  "legend": {
    "0": "Neutral or favourable: the tenant can leave on ordinary notice.",
    "1": "Mild: a short notice period or a small fee.",
    "2": "Moderate: notice over 60 days, or a fee of about one month's rent.",
    "3": "Severe: forfeits the deposit or owes rent for the remaining term."
  },
  "probabilities": { "0": 0.02, "1": 0.08, "2": 0.37, "3": 0.53 },
  "confidence": 0.71
}
```

Read the level, not just the number. Take the highest-probability level for the label, show the expected score beside it to two decimals, and show the per-level bars. Two different distributions can share an expected value, so the bars are not decoration.

## Single-select is the only kind of choice

This is the place the product goes wrong quietly. A `choice` question returns exactly one winner. There is no multi-select type. If a user wants to tick several boxes ("which of these clauses are in here?"), that is one `noul` question per box. A single `choice` question listing six clauses would return one clause and silently drop the other five.

The builder therefore has two modes for any list of options, and the toggle says which is which:

- Pick one compiles to a single choice question.
- Tick all that apply compiles to one noul question per option, with derived keys.

**Compiling a list of options**

```
group "clauses_present", options [deposit, lock_in, arbitration, pets]

Pick one
  "clauses_present": {
    "type": "choice",
    "instructions": "Which of these clauses is the agreement built around?",
    "criteria": { "deposit": "...", "lock_in": "...", "arbitration": "...", "pets": "..." }
  }

Tick all that apply
  "clauses_present__deposit":     { "type": "noul", "instructions": "Does this agreement contain a deposit clause? ..." }
  "clauses_present__lock_in":     { "type": "noul", "instructions": "Does this agreement contain a lock-in clause? ..." }
  "clauses_present__arbitration": { "type": "noul", "instructions": "Does this agreement contain an arbitration clause? ..." }
  "clauses_present__pets":        { "type": "noul", "instructions": "Does this agreement contain a pets clause? ..." }
```

The key is `groupKey` plus two underscores plus `optionKey`, cut to 64 characters if needed. The client keeps the mapping, so the results screen renders the group back as one checkbox list instead of four unrelated rows. The toggle carries a line under it saying what it costs: "This sends 4 questions, one per option."

> **Zero questions is not a valid request**
>
> The submit button stays disabled until there is at least one valid question, and the reason sits next to the button. A choice with one option, a score with one level, or an empty instruction is invalid and is named as such before submit, not after a 400.

## Building the shared input

The file is the shared input. Add nothing else to it in v1: no instructions preamble, no metadata block. Google's own guidance is to send only the fields the questions need, because unrelated content lowers accuracy.

If you do add a text block later, remember two things: adjacent text blocks concatenate with no separator, so include your own newline, and the model sees one flat input with no structure markers beyond the block boundaries.

## The token budget

Input tokens are the entire cost model, and the file dominates it. Google bills the shared input once per request however many questions you ask, so asking forty questions instead of four costs almost nothing extra. A 60 page PDF costs the same either way, and it is not small.

Which means the dangerous direction is not "too many questions". It is one large file that quietly exceeds the window, or a file that fits the window and blows the per-minute budget.

The estimator, in order:

1. Start with the documented anchors only. A PDF sends rendered page images and extracted text by default, and both count: roughly 520 image tokens per page at the default medium resolution and about 266 at low. The context window is 262,144 tokens. Those three numbers are the only ones Google publishes for this.
2. For every other type, measure instead of guessing. Upload five real files per type, read usage.total_input_tokens from the response, and derive tokens per page, per megapixel and per minute. Put those constants in one file, web/lib/tokens.ts, each with a comment saying where the number came from and the date it was measured.
3. Hard stop above 240,000 estimated tokens, with a message that names the estimate and the limit. Warn above 150,000. Never truncate the file and send the rest: a silently shortened contract gives confident answers about clauses that were cut.
4. Offer resolution "low" for a PDF above the warn line. It roughly halves the page-image cost and is a real trade, not a free win: fine print gets harder to read.
5. Reconcile after the call. Compare the estimate with the real usage.total_input_tokens and log the ratio, number only. If the ratio drifts past about 1.3, the constants are wrong and the hard stop is not protecting anything.

> **A 200 page PDF is the stress case**
>
> At medium resolution that is about 104,000 image tokens before any extracted text, so a quarter of the context window for one file. The product takes one file per request, so you cannot split the token cost across two calls without splitting the PDF itself. And one file that size already uses more than two minutes of free-tier token budget, which is the next problem.

## The 50,000 token per minute ceiling

The free tier allows 50,000 input tokens a minute. That is a throughput limit across requests, not a limit on one request: a single large file can exceed the whole minute on its own. The first call in that minute succeeds and the next one is a 429 until the window clears.

The app does three things about it and nothing more. One request at a time, with the submit button disabled while a call is in flight. A visible estimate that tells the user when a file will use their whole minute. A plain 429 message that says roughly how long to wait.

Do not build a queue, a retry loop, a token bucket or a background worker in v1. A single user with one tab cannot generate enough traffic to need any of it, and each one is a place for a request to hang.

> **Free tier disclosure, exact copy, before upload**
>
> Free tier: Google uses what you upload to improve its products. Do not upload anything confidential. A paid API key turns this off.
>
> Show it above the submit button, not in a footer and not behind a link. The user is about to upload a rental agreement. This is the one piece of copy in the product that has to be impossible to miss.

- The disclosure is on the upload screen, visible before the file can be submitted.
- The proxy sets no key and no billing account. Whatever key is in GEMINI_API_KEY decides the tier, and the app should say which tier it is running on in the README rather than guess.
- If the app is ever pointed at real client work, it needs a paid key first. Write that in the README, not in the UI.

## The upstream call

This is the exact request the proxy builds. Nothing else in the system talks to Google.

**Request**

```http
POST https://generativelanguage.googleapis.com/v1beta/decisions
Content-Type: application/json
x-goog-api-key: <GEMINI_API_KEY>

{
  "model": "gemini-decision-2",
  "input": [
    {
      "type": "document",
      "data": "<base64 of the file bytes>",
      "mime_type": "application/pdf",
      "resolution": "medium"
    }
  ],
  "questions": {
    "has_lock_in": {
      "type": "noul",
      "instructions": "Does this agreement lock the tenant in for a fixed minimum term before they can end it?",
      "criteria": {
        "true_description": "A minimum term or fixed notice window that stops the tenant leaving early.",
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
      "criteria": ["Neutral", "Mild", "Moderate", "Severe"]
    }
  }
}
```

> **Unverified: the auth header**
>
> The API reference documents the method, POST /v1beta/decisions, and the body fields model, input and questions. It prints no REST sample and no auth header. x-goog-api-key is how the Gemini API authenticates a key on its other v1beta endpoints, so that is the first thing to try, but this document cannot confirm it. Send one curl with a single question before writing any Go, and put what worked in the README. The SDK form is documented (google-genai 3.2 or later, client.decisions.create); raw REST is not.

Note the field names on the input block: `type`, `data`, `mime_type`, and an optional `resolution`. Not `inlineData`, not `mimeType`. The Decisions API uses the Interactions API content block schema, not the older generateContent parts schema, and getting that wrong produces a 400 that does not say which field it disliked.

## The response

Values below are illustrative. The shapes and field names are from the reference.

**Response**

```json
{
  "answers": {
    "has_lock_in": {
      "type": "noul",
      "noul": 0.93,
      "confidence": 0.93
    },
    "notice_period": {
      "type": "choice",
      "choice": "thirty_to_sixty_days",
      "probabilities": {
        "none": 0.01,
        "over_60_days": 0.06,
        "thirty_to_sixty_days": 0.88,
        "unclear": 0.03,
        "under_30_days": 0.02
      },
      "confidence": 0.88
    },
    "termination_risk": {
      "type": "score",
      "score": 2.41,
      "legend": { "0": "Neutral", "1": "Mild", "2": "Moderate", "3": "Severe" },
      "probabilities": { "0": 0.02, "1": 0.08, "2": 0.37, "3": 0.53 },
      "confidence": 0.71
    }
  },
  "usage": {
    "total_input_tokens": 41280,
    "input_tokens_by_modality": [
      { "modality": "image", "tokens": 38400 },
      { "modality": "text", "tokens": 2880 }
    ],
    "total_output_tokens": 0,
    "total_tokens": 41280
  }
}
```

Three things to handle that are easy to miss. `probabilities` keys are strings even for score levels, so a Go map is `map[string]float64` and not a slice. `legend` only appears on score answers. And `total_output_tokens` is always 0, which means it is never a result and never a success signal.

A blocked request can arrive two ways: an HTTP 400 with an `error` object whose `code` is one of `safety`, `prohibited_content`, `blocklist`, `image_safety` or `content_blocked`, or a response whose `answers` is empty with a block reason on `prompt_feedback`. Handle both. An empty answers map is never a success.

## The proxy endpoint

One route, `POST /api/decide`, multipart/form-data.

|  |  |  |
| --- | --- | --- |
| file | Required. One part, binary. The part's Content-Type carries the declared MIME type. | binary |
| questions | Required. A JSON string holding the questions map exactly as the API takes it. Validated before it is forwarded. | JSON string |
| resolution | Optional. low, medium, high or ultra_high. Default medium. ultra_high is rejected for a document or video block. | optional |

Success, HTTP 200:

**Proxy response**

```json
{
  "answers": { "...": "exactly as Google returned it" },
  "usage": {
    "total_input_tokens": 41280,
    "input_tokens_by_modality": [{ "modality": "image", "tokens": 38400 }, { "modality": "text", "tokens": 2880 }],
    "total_output_tokens": 0
  },
  "elapsed_ms": 2410
}
```

Pass `answers` and `usage` through unchanged. Do not reshape, rename or fill in defaults. The client then renders from the same shapes the API documents, which keeps one schema in the codebase instead of two that drift.

`elapsed_ms` is measured around the upstream call only, not around the upload. It is the number the UI shows, so it must be real.

Every failure uses one shape:

**Error response**

```json
{ "error": { "code": "file_too_large", "message": "This PDF is 61.4 MB. The limit for a PDF is 50 MB." } }
```

## Status mapping

|  |  |
| --- | --- |
| 400 invalid_questions | A question breaks a rule: count, key pattern, option count, level count, empty instruction. The message names the rule and the question key. |
| 400 blocked | Google blocked the input on a safety filter. Pass through its code and nothing else. |
| 413 file_too_large | Over 100 MB, or over 50 MB for a PDF. Nothing was sent upstream. |
| 415 unsupported_media_type | Not in the allowlist, or the declared type contradicts the extension. Nothing was sent upstream. |
| 422 empty_file | Zero bytes, or a file that did not parse as multipart. Nothing was sent upstream. |
| 429 rate_limited | Google returned 429. Pass Retry-After when it exists. |
| 502 upstream_error | Google returned a 5xx, or a body that did not parse. Do not echo the body. |
| 504 upstream_timeout | The 120 second deadline on the upstream call expired. |

> **The key never leaves the server**
>
> Read it from GEMINI_API_KEY in the server process only. Never in a NEXT_PUBLIC_ variable, a client bundle, a query string, a cookie, or a log line. The proxy never echoes the request back to the client, because that request holds the whole file, and it never forwards a Google header set, because that can carry the key. Map error.message and error.code from Google's body and drop the rest of it.

## Architecture

**One hop, nothing stored**

```
browser (Next.js)                    Go proxy                     Google
-----------------                    --------                     ------
file picker
question builder
     |  multipart/form-data
     +------------------------------>  POST /api/decide
                                            |
                                            | validate MIME, size, questions
                                            | base64 the bytes
                                            |
                                            +-- POST /v1beta/decisions -->  gemini-decision-2
                                            |                              (262,144 token window)
                                            <-- answers + usage ----------+
                                            |
                                            | add elapsed_ms
     <-------- JSON answers ----------------+
                                            |
                                       nothing kept
```

Three properties matter and nothing else does. The key never reaches the browser. No file content is written anywhere. One submit is exactly one upstream request.

There is no queue, no worker, no cache, no database and no session. If you find yourself adding one of those, the design has drifted.

## Go project layout

One file per responsibility. If a file grows past about 200 lines, something in it belongs somewhere else.

|  |  |
| --- | --- |
| cmd/decisions/main.go | Env and flags, http.Server, routes, graceful shutdown. Fails fast if GEMINI_API_KEY is empty. |
| internal/api/handler.go | POST /api/decide: parse multipart, validate, call the client, write JSON. No business logic beyond orchestration. |
| internal/api/errors.go | Error code to HTTP status to JSON body. The only place a status code is chosen. |
| internal/media/allowlist.go | MIME allowlist, block type for each type, per-type size caps, extension fallback, declared-type-versus-extension check. |
| internal/decisions/types.go | Request and response structs, field names spelled exactly as the API spells them, including json tags. |
| internal/decisions/client.go | The upstream call: base64, headers, 120 second deadline, status and body mapping. |
| internal/decisions/validate.go | Question count, key pattern, option and level counts, instruction presence, resolution validity per block type. |
| web/ | The Next.js app. Separate build, separate deploy target, same origin as the proxy. |

## Go specifics

- Use net/http and nothing else. No framework, no ORM, no migrations, no dependency injection container.
- Cap the request body with io.LimitReader at 110 MB, so a hostile upload cannot exhaust memory. A 100 MB inline cap plus multipart overhead fits inside that.
- One http.Client with a 120 second timeout, created once and reused. A fresh client per request leaks connections.
- context.WithTimeout on the upstream call, so a slow Google response cannot hold a goroutine past the deadline.
- No retries in v1. A retry on a 429 spends quota you do not have, and a retry on a 5xx hides a failure you need to see.
- log/slog with a request id, MIME type, byte size, estimated tokens, upstream status and elapsed ms. Never the file bytes, the base64, the question text, the answers or the key.
- Send Cache-Control: no-store on every proxy response. An answer set is a user's document contents by inference.
- Serve the Next.js build from the same origin as the proxy, or put the proxy behind the same host. No CORS wildcard, no Access-Control-Allow-Origin: *.

## Screen 1: upload

- A drop zone and a file input with accept set to the exact MIME list. accept is a hint for the file dialog, not a check; validate again on selection.
- On selection, read the type, fall back to the extension table, check the size cap for that type, estimate tokens. Show the name, the type, the size and the estimate.
- If the type is unsupported, show the rejection copy and disable everything else. Do not start an upload and then fail.
- Show the free-tier disclosure before the submit path is reachable.
- Nothing is sent on selection. The file leaves the machine when the user submits, and not before.

## Screen 2: questions

- A preset picker: rental agreement, job offer, insurance policy. Choosing one loads its questions into the builder, editable, nothing locked. Each preset is a JSON file in the client, not a server endpoint.
- Add question, three types. Each row holds the type, the instruction, the criteria editor and a delete control.
- Every list of options has the Pick one / Tick all toggle, with the line under it saying how many questions it compiles to.
- Live counts: questions used out of 1,000, and estimated total tokens including the file.
- Submit is disabled, with the reason beside it, when there is no file, zero questions, any invalid question, or an estimate over the hard stop.

> **Preset content is the real work**
>
> The engine is a few hundred lines. The presets are what makes the product useful, and they are just JSON: ten to fifteen well-written questions per document type, with criteria that define the ambiguous cases. Write the rental agreement preset first and test it on a real agreement you have read yourself.

## Screen 3: results

- Header: file name, number of questions, elapsed_ms from the proxy, and total_input_tokens from usage. All measured, none hardcoded.
- One card per question, in the order the user wrote them, grouped the way the builder grouped them.
- noul: the label Yes or No from noul >= 0.5, the probability as a percentage, and confidence as its own number. Show both. One without the other is misleading.
- choice: the winning option description, then every option with its probability as a bar. A user looking at 0.51 against 0.49 needs to see that.
- score: the highest-probability level and its description, the expected score to two decimals, then the per-level bars.
- An uncertain badge when confidence is below CONFIDENCE_FLOOR, one constant in one file, default 0.70.
- A copy JSON button with the full response, so the user can keep the numbers.
- No explanation text anywhere. There is nothing to explain with.

One more rule for this screen: never invent a confidence threshold per question type in the view layer. Decision 2 changed both the probability range and the score confidence, and Google says to recalibrate thresholds per question type on real examples. One floor, in one place, so it can be tuned after the first twenty real files.

## What to measure before calling it done

Two tables in the README, filled from real calls, not from this document.

1. Latency: five files per type at small, medium and large, with elapsed_ms from the proxy. That table decides what the UI is allowed to say about speed. Until it exists, the UI says nothing about speed.
2. Tokens: usage.total_input_tokens for the same fifteen files, beside the estimate the client produced. The ratio between them is the only evidence that the hard stop works.

## Errors and edge cases

|  |  |
| --- | --- |
| Unsupported type | Rejected in the browser. Nothing uploaded, nothing billed. The message lists what is supported. |
| File over the cap | Over 100 MB, or over 50 MB for a PDF. Rejected in the browser with the actual size and the limit. The proxy returns 413 if it is forced past the client. |
| Estimate over 262,144 | Hard stop before upload. The message names the estimate and the limit, and offers low resolution for a PDF. |
| Estimate over 150,000 | A warning that the call will use the whole free-tier minute, not a block. |
| 429 from Google | "The free tier allows 200 requests and 50,000 tokens a minute. Try again in about a minute." Show Retry-After when Google sends it. |
| Upstream timeout at 120s | 504. "Google did not answer within two minutes. A large video or PDF is the usual cause." |
| Safety block | 400 with Google's code mapped to plain words, and the code itself visible so it can be reported. "Nothing was stored. Try a different file." |
| Empty or zero-byte file | 422 before the call. A file that did not parse as multipart is the same case. |
| Zero questions | Submit is disabled. No request is ever built, so there is nothing to validate server-side. |
| Audio or video with no speech | The model still answers, and the confidence will be low. Say so in the results, not as an error. |
| The answer is not in the file | A choice question still returns an option, because probability always distributes across what you gave it. Confidence is the only hint. This is a product limitation, not a bug, and the UI should not hide it. |

## Non-functional requirements

- No persistence. No disk write, no database, no cache, no temp file, no os.CreateTemp. The bytes live in one request's memory and are released when it ends.
- No content in logs. Not the file, not the base64, not the question text, not the answers. Sizes, types, timings, statuses and an opaque request id only.
- Key handling. Server environment only. A startup check fails fast when GEMINI_API_KEY is empty. The proxy strips the auth header from anything it logs or returns.
- Timeouts. 120 seconds upstream, 130 seconds on the client fetch, 110 MB body cap, 15 second header read timeout.
- Same origin. One host for the app and the proxy. No wildcard CORS.
- No caching. Cache-Control: no-store on every proxy response.
- One request at a time per tab. The submit button is disabled while a call is in flight, which also keeps one user from tripping the per-minute limit by double-clicking.
- No analytics on file content. If you add analytics at all, it records event names and timings, never file names, question text or answers.

## Acceptance criteria

Each line is checkable by running the app or grepping the code. If one of them cannot be checked, it is written badly, not proven.

1. A PDF with 3 questions returns 3 answers under the same keys, and the results screen shows one card per question in the order they were written.
2. Uploading a .docx is rejected before any network request, and the message lists the supported types.
3. Uploading a .heic from Safari, where File.type is empty, is accepted through the extension table and reaches Google as image/heic.
4. curl -F file=@x.docx against /api/decide returns 415, which proves the server check exists independently of the browser.
5. A request with zero questions never reaches the proxy: the submit button is disabled and the reason is on screen.
6. A choice question with one option is rejected by the proxy with 400 invalid_questions before the upstream call.
7. A tick-all group of 4 options sends 4 noul questions with keys group__option and renders as 4 checkboxes with 4 probabilities.
8. grep -r "GEMINI_API_KEY" web/ returns nothing, and the built client bundle contains no key material.
9. A forced 61 MB PDF returns 413 file_too_large with a message that names both the size and the limit.
10. Every error path returns the {error:{code,message}} shape, and no Google header or raw Google body reaches the client.
11. Logs from one full request contain the byte size, the MIME type, the elapsed ms and the token count, and none of the file's text.
12. usage.total_output_tokens is 0 on every response, and no code path reads it as a result or as a success signal.
13. The results header shows elapsed_ms measured by the proxy, and the README latency table is filled from real calls, not from the docs.
14. The free-tier disclosure is visible before the file can be submitted, on the same screen as the submit button.
15. A score question returns a fractional score, the highest-probability level is the label shown, and the per-level bars match the probabilities in the response.

## Milestones

1. Day 1, upload plus one hardcoded checklist, end to end. One PDF, five fixed questions, the raw JSON printed on the page. No builder, no presets, no styling. If this does not work in a day, the problem is the key or the auth header, and finding that out first is the entire point of the milestone.
2. Day 2, the three question types in the builder, validation on every limit, and the tick-all compiler.
3. Day 3, the token estimator, the hard stop, the resolution choice, and the free-tier disclosure.
4. Day 4, the results screen: confidence floor, per-option bars, level labels, copy JSON, measured latency in the header.
5. Day 5, error mapping end to end, every acceptance criterion above checked off, and a README with the measured latency and token tables from ten real files.

Do not start with the design. The first milestone exists to prove the request shape and the auth header, which are the two things this spec cannot prove for you. Everything after that is UI over a working call.

## What I could not verify

Stated plainly so the coding agent does not build on a guess.

- The REST auth header. The reference documents the method and the body but prints no REST sample. Confirm with one curl before writing the client, and write down what worked.
- Token counts per image megapixel, per minute of audio and per minute of video. Only the PDF page-image figures and the 262,144 window are documented. Measure the rest and put the measurement date next to each constant.
- Real latency. Nothing in the docs gives a number that survives contact with a 40 MB PDF. Measure it before the UI says anything about speed.
- How often safety filters fire on ordinary contracts and agreements. The API can block with safety, prohibited_content, blocklist, image_safety or content_blocked, and whether real legal text trips those is unknown. Log the code, never the content, and find out from your own traffic.
- Whether a Go SDK exists for the Decisions API. The docs name the Python and JavaScript SDKs at version 3.2 or later. The proxy uses raw REST, so this blocks nothing, but do not assume a Go client exists.

> **If something here disagrees with the docs, the docs win**
>
> This document was written from Google's Decisions API guide, its API reference and its rate-limit page on Sun 20 Dec 2026. The API is in Beta, which means field names and limits can change without a version bump. Before the first commit, re-read the request and response reference and correct this document where it is wrong.

## The whole product in one paragraph

Upload one file, ask up to a thousand closed-ended questions about it, get a typed answer and a confidence for every one, in a single request, with the key held on the server and nothing stored. That is the product. Everything else in this document exists to keep those four sentences true when the file is 40 MB and the answer is wrong.

Model facts checked against Google's Decisions API guide, API reference and rate-limit page on Sun 20 Dec 2026. Nothing here is built or deployed. The auth header, the latency figures and every token constant other than the PDF page-image estimate still need measuring.
