import type { CompiledQuestion, FileMeta, Resolution } from "./types";

/** The Decisions context window: 262,144 input tokens, 0 output tokens. */
export const CONTEXT_WINDOW = 262_144;

/** Above this the call eats the whole free-tier minute. A warning, not a block. */
export const WARN_TOKENS = 150_000;

/** Above this the file cannot fit the window. A hard stop, before any upload. */
export const HARD_STOP_TOKENS = 240_000;

/**
 * Every constant below was measured against gemini-decision-2 on 20 Dec 2026
 * through this app's own proxy (see README, "Measurements"). Re-measure before
 * trusting them; the API is in beta.
 */

/** PDF rendered page image. Measured exact on 1, 3, 10 and 25 page PDFs. */
export const PDF_PAGE_IMAGE_TOKENS: Record<"low" | "medium", number> = {
  low: 266,
  medium: 520,
};

/**
 * PDF extracted text rides along with the page images and counts too: 11,788
 * bytes of dense text measured 1,976 text tokens, about 1 token per 6 bytes of
 * PDF. Dense text PDFs are the case the old byte-per-page guess got wrong by 28x.
 */
export const PDF_TEXT_TOKENS_PER_BYTE = 1 / 6;

/**
 * Images are flat per image per resolution, not per megapixel: 0.065 MP to 6 MP
 * all measured 529 tokens at medium.
 */
export const IMAGE_TOKENS: Record<Resolution, number> = {
  low: 258,
  medium: 529,
  high: 1_089,
  ultra_high: 2_188,
};

/** Audio measured 30 tokens per second, plus ~3 tokens of fixed overhead. */
export const AUDIO_TOKENS_PER_SECOND = 30;

/** Video measured 68 tokens per started second (63 image + 5 audio); 271 at high. */
export const VIDEO_TOKENS_PER_SECOND: Record<"low" | "medium" | "high", number> = {
  low: 68,
  medium: 68,
  high: 271,
};

/**
 * Fallbacks, used only when the browser could not measure the file. 438 KB per
 * page is the average of five scanned agreements; a text PDF is far denser.
 */
export const PDF_BYTES_PER_PAGE = 438_000;
const AUDIO_BYTES_PER_SECOND = 900;
const VIDEO_BYTES_PER_SECOND = 2_100;

export interface Estimate {
  tokens: number;
  pages?: number;
  perPage?: number;
  /** True when the estimate rests on a measured page count or duration. */
  measured: boolean;
  note: string;
}

export function estimateFileTokens(file: FileMeta, resolution: Resolution): Estimate {
  if (file.block === "document") {
    const res = resolution === "low" ? "low" : "medium";
    const measured = Boolean(file.pages);
    const pages = file.pages ?? Math.max(1, Math.round(file.size / PDF_BYTES_PER_PAGE));
    const imageTokens = pages * PDF_PAGE_IMAGE_TOKENS[res];
    const textTokens = Math.round(file.size * PDF_TEXT_TOKENS_PER_BYTE);
    const tokens = imageTokens + textTokens;
    return {
      tokens,
      pages,
      perPage: Math.round(tokens / pages),
      measured,
      note: `≈ ${Math.round(tokens / pages)} tokens per page · ${res} resolution${
        measured ? "" : " · page count estimated from file size"
      }`,
    };
  }

  if (file.block === "image") {
    return {
      tokens: IMAGE_TOKENS[resolution],
      measured: true,
      note: `flat per image at ${resolution} resolution`,
    };
  }

  if (file.block === "audio") {
    if (file.durationSec) {
      return {
        tokens: Math.ceil(file.durationSec * AUDIO_TOKENS_PER_SECOND) + 3,
        measured: true,
        note: `${file.durationSec.toFixed(1)} s at 30 tokens per second`,
      };
    }
    const seconds = Math.round(file.size / AUDIO_BYTES_PER_SECOND);
    return {
      tokens: Math.max(1, seconds) * AUDIO_TOKENS_PER_SECOND,
      measured: false,
      note: "duration unreadable · per-byte estimate",
    };
  }

  const perSecond = VIDEO_TOKENS_PER_SECOND[resolution === "high" ? "high" : "medium"];
  if (file.durationSec) {
    return {
      tokens: Math.ceil(file.durationSec) * perSecond,
      measured: true,
      note: `${file.durationSec.toFixed(1)} s at ${perSecond} tokens per started second`,
    };
  }
  return {
    tokens: Math.round(file.size / VIDEO_BYTES_PER_SECOND) * perSecond,
    measured: false,
    note: "duration unreadable · per-byte estimate",
  };
}

/** Question text is tiny next to the file, but it is not free: ~1 token per 4 chars. */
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

/**
 * Counts PDF page objects without a parser: `/Type /Page` for ordinary files,
 * then the page tree's `/Count` for files that pack pages into object streams.
 * Returns null when neither appears, so the caller can fall back to file size.
 */
async function measurePdfPages(file: File): Promise<number | null> {
  const CHUNK = 1 << 20;
  const OVERLAP = 24;
  const pageObject = /\/Type\s*\/Page(?![a-zA-Z])/g;
  const pageCount = /\/Count\s+(\d+)/g;
  let pages = 0;
  let maxCount = 0;
  let carry = "";

  for (let offset = 0; offset < file.size; offset += CHUNK) {
    const bytes = new Uint8Array(await file.slice(offset, offset + CHUNK).arrayBuffer());
    let text = "";
    for (let i = 0; i < bytes.length; i += 4096) {
      text += String.fromCharCode(...bytes.subarray(i, i + 4096));
    }
    text = carry + text;
    carry = text.slice(-OVERLAP);

    pages += text.match(pageObject)?.length ?? 0;
    for (const match of text.matchAll(pageCount)) {
      const value = Number(match[1]);
      if (Number.isFinite(value) && value > maxCount) maxCount = value;
    }
  }

  if (pages > 0) return pages;
  if (maxCount > 0) return maxCount;
  return null;
}

/** Reads an audio or video file's duration from its own metadata. */
function measureDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    if (typeof document === "undefined") {
      resolve(null);
      return;
    }
    const element = document.createElement(file.type.startsWith("video/") ? "video" : "audio");
    const url = URL.createObjectURL(file);
    const finish = (value: number | null) => {
      clearTimeout(timer);
      element.removeAttribute("src");
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), 5000);
    element.preload = "metadata";
    element.onloadedmetadata = () => {
      const duration = element.duration;
      finish(Number.isFinite(duration) && duration > 0 ? duration : null);
    };
    element.onerror = () => finish(null);
    element.src = url;
  });
}

/**
 * Measures what the estimate needs and the file size cannot tell you: PDF page
 * count, or audio and video duration. Runs once on selection, before submit.
 */
export async function measureFile(
  file: File,
  meta: Pick<FileMeta, "mimeType" | "block">
): Promise<Pick<FileMeta, "pages" | "durationSec">> {
  try {
    if (meta.block === "document") {
      const pages = await measurePdfPages(file);
      return pages ? { pages } : {};
    }
    if (meta.block === "audio" || meta.block === "video") {
      const durationSec = await measureDuration(file);
      return durationSec ? { durationSec } : {};
    }
  } catch {
    // A measurement that fails just leaves the fallback estimate in place.
  }
  return {};
}
