#!/usr/bin/env node
// Sends every synthetic sample through the running Go proxy and records real
// usage + elapsed_ms. Paces calls to stay under the free-tier 50,000 TPM limit.
//
// Usage: PROXY_URL=http://127.0.0.1:18080 node scripts/measure_samples.mjs <manifest.json> <results.json>

import fs from "node:fs"
import path from "node:path"

const manifestPath = process.argv[2]
const resultsPath = process.argv[3]
if (!manifestPath || !resultsPath) {
  console.error("usage: measure_samples.mjs <manifest.json> <results.json>")
  process.exit(1)
}
const proxyUrl = (process.env.PROXY_URL || "http://127.0.0.1:18080").replace(/\/+$/, "")
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"))
const questions = JSON.stringify({
  q: { type: "noul", instructions: "Does this input contain the number 42?" },
})

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Rolling 60 s token window.
const window = []
function pruneWindow() {
  const cutoff = Date.now() - 60_500
  while (window.length && window[0].t < cutoff) window.shift()
}
function windowSum() {
  pruneWindow()
  return window.reduce((sum, entry) => sum + entry.tokens, 0)
}
async function pace(estimatedTokens = 3000) {
  for (;;) {
    const sum = windowSum()
    if (sum + estimatedTokens <= 46_000) return
    const oldest = window[0]
    const wait = Math.max(500, oldest.t - (Date.now() - 60_500) + 250)
    await sleep(Math.min(wait, 15_000))
  }
}

async function callProxy(sample) {
  for (let attempt = 0; attempt < 5; attempt++) {
    await pace()
    const form = new FormData()
    const bytes = fs.readFileSync(sample.path)
    form.append("file", new Blob([bytes], { type: sample.mime }), sample.filename)
    form.append("questions", questions)
    if (!sample.mime.startsWith("audio/")) form.append("resolution", "medium")
    let res
    try {
      res = await fetch(`${proxyUrl}/api/decide`, { method: "POST", body: form })
    } catch (err) {
      return { ok: false, error: `network: ${err.message}` }
    }
    const text = await res.text()
    let payload
    try {
      payload = JSON.parse(text)
    } catch {
      payload = null
    }
    if (res.status === 429) {
      const retry = Number(res.headers.get("retry-after"))
      const waitMs = (Number.isFinite(retry) && retry > 0 ? retry : 20) * 1000 + 500
      console.log(`429 on ${sample.id}, waiting ${Math.round(waitMs / 1000)}s`)
      await sleep(waitMs)
      continue
    }
    if (!res.ok || !payload?.usage) {
      return {
        ok: false,
        status: res.status,
        error: payload?.error?.code || `HTTP ${res.status}`,
        message: payload?.error?.message,
      }
    }
    const tokens = payload.usage.total_input_tokens || 0
    window.push({ t: Date.now(), tokens })
    return {
      ok: true,
      total_input_tokens: tokens,
      modalities: payload.usage.input_tokens_by_modality || [],
      total_output_tokens: payload.usage.total_output_tokens,
      elapsed_ms: payload.elapsed_ms,
      answers: Object.keys(payload.answers || {}),
      attempts: attempt + 1,
    }
  }
  return { ok: false, status: 429, error: "rate_limited_after_retries" }
}

function nonTextTokens(modalities = []) {
  return modalities.filter((entry) => entry.modality !== "text").reduce((sum, entry) => sum + entry.tokens, 0)
}

const results = []
let done = 0
for (const sample of manifest) {
  const sizeBytes = fs.statSync(sample.path).size
  const outcome = await callProxy(sample)
  const row = {
    id: sample.id,
    family: sample.family,
    mime: sample.mime,
    filename: sample.filename,
    label: sample.label,
    note: sample.note,
    size_bytes: sizeBytes,
    ...outcome,
  }
  if (outcome.ok) row.file_non_text_tokens = nonTextTokens(outcome.modalities)
  results.push(row)
  done += 1
  const brief = row.ok
    ? `total=${row.total_input_tokens} nonText=${row.file_non_text_tokens} ms=${row.elapsed_ms}`
    : `ERROR ${row.status || ""} ${row.error || ""}`
  console.log(`[${done}/${manifest.length}] ${row.mime} ${row.label} (${sizeBytes} B) ${brief}`)
}

fs.mkdirSync(path.dirname(resultsPath), { recursive: true })
fs.writeFileSync(resultsPath, JSON.stringify(results, null, 2))
const okCount = results.filter((row) => row.ok).length
console.log(`wrote ${resultsPath}: ${okCount}/${results.length} ok`)
