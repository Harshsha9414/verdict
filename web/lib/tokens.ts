import type { CompiledQuestion, FileMeta, Resolution } from "./types";

/** The Decisions context window: 262,144 input tokens, 0 output tokens. */
export const CONTEXT_WINDOW = 262_144;

/** Above this the call eats the whole free-tier minute. A warning, not a block. */
export const WARN_TOKENS = 150_000;

/** Above this the file cannot fit the window. A hard stop, before any upload. */
export const HARD_STOP_TOKENS = 240_000;

/**
 * PDF page-image cost, the only two figures Google publishes for this model:
 * roughly 520 tokens per page at the default medium resolution, about 266 at low.
 */
export const PDF_PAGE_IMAGE_TOKENS: Record<"low" | "medium", number> = {
  low: 266,
  medium: 520,
};

/** Extracted text that rides along with each rendered page. Unmeasured placeholder. */
export const PDF_TEXT_TOKENS_PER_PAGE = 140;

/**
 * Bytes per page for a scanned PDF, used to turn a file size into a page count
 * without parsing the file. 438 KB per page is the average of the five scanned
 * agreements measured on 20 Dec 2026. Re-measure before trusting it.
 */
export const PDF_BYTES_PER_PAGE = 438_000;

/** Image, audio and video constants are per-byte placeholders until measured. */
const IMAGE_TOKENS_PER_BYTE = 1 / 1150;
const AUDIO_TOKENS_PER_BYTE = 1 / 900;
const VIDEO_TOKENS_PER_BYTE = 1 / 2100;

export interface Estimate {
  tokens: number;
  pages?: number;
  perPage?: number;
  note: string;
}

export function estimateFileTokens(file: FileMeta, resolution: Resolution): Estimate {
  const res = resolution === "low" ? "low" : "medium";
  if (file.block === "document") {
    const pages = Math.max(1, Math.round(file.size / PDF_BYTES_PER_PAGE));
    const perPage = PDF_PAGE_IMAGE_TOKENS[res] + PDF_TEXT_TOKENS_PER_PAGE;
    return {
      tokens: pages * perPage,
      pages,
      perPage,
      note: `≈ ${perPage} tokens per page · ${res} resolution`,
    };
  }
  if (file.block === "image") {
    return { tokens: Math.round(file.size * IMAGE_TOKENS_PER_BYTE), note: "per-byte estimate, unmeasured" };
  }
  if (file.block === "audio") {
    return { tokens: Math.round(file.size * AUDIO_TOKENS_PER_BYTE), note: "per-byte estimate, unmeasured" };
  }
  return { tokens: Math.round(file.size * VIDEO_TOKENS_PER_BYTE), note: "per-byte estimate, unmeasured" };
}

/** Question text is tiny next to the file, but it is not free. */
export function estimateQuestionTokens(compiled: CompiledQuestion[]) {
  return compiled.reduce((total, q) => {
    const criteria = JSON.stringify(q.criteria ?? "");
    return total + Math.ceil((q.instructions.length + criteria.length) / 4);
  }, 0);
}

export type EstimateLevel = "ok" | "warn" | "stop";

export function estimateLevel(tokens: number): EstimateLevel {
  if (tokens > HARD_STOP_TOKENS) return "stop";
  if (tokens > WARN_TOKENS) return "warn";
  return "ok";
}
