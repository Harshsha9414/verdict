import type { FileMeta } from "./types";

type Block = FileMeta["block"];

interface TypeRule {
  mime: string;
  block: Block;
  cap: number;
}

const MB = 1_000_000;

/**
 * The allowlist from the Decisions API file matrix. `cap` is the inline cap for
 * that block: 50 MB for a PDF, 100 MB for everything else.
 */
export const TYPE_RULES: Record<string, TypeRule> = {
  "application/pdf": { mime: "application/pdf", block: "document", cap: 50 * MB },

  "image/png": { mime: "image/png", block: "image", cap: 100 * MB },
  "image/jpeg": { mime: "image/jpeg", block: "image", cap: 100 * MB },
  "image/webp": { mime: "image/webp", block: "image", cap: 100 * MB },
  "image/heic": { mime: "image/heic", block: "image", cap: 100 * MB },
  "image/heif": { mime: "image/heif", block: "image", cap: 100 * MB },
  "image/gif": { mime: "image/gif", block: "image", cap: 100 * MB },
  "image/bmp": { mime: "image/bmp", block: "image", cap: 100 * MB },
  "image/tiff": { mime: "image/tiff", block: "image", cap: 100 * MB },

  "audio/wav": { mime: "audio/wav", block: "audio", cap: 100 * MB },
  "audio/mp3": { mime: "audio/mp3", block: "audio", cap: 100 * MB },
  "audio/mpeg": { mime: "audio/mpeg", block: "audio", cap: 100 * MB },
  "audio/aiff": { mime: "audio/aiff", block: "audio", cap: 100 * MB },
  "audio/aac": { mime: "audio/aac", block: "audio", cap: 100 * MB },
  "audio/ogg": { mime: "audio/ogg", block: "audio", cap: 100 * MB },
  "audio/flac": { mime: "audio/flac", block: "audio", cap: 100 * MB },
  "audio/m4a": { mime: "audio/m4a", block: "audio", cap: 100 * MB },
  "audio/opus": { mime: "audio/opus", block: "audio", cap: 100 * MB },
  "audio/webm": { mime: "audio/webm", block: "audio", cap: 100 * MB },
  "audio/l16": { mime: "audio/l16", block: "audio", cap: 100 * MB },
  "audio/alaw": { mime: "audio/alaw", block: "audio", cap: 100 * MB },
  "audio/mulaw": { mime: "audio/mulaw", block: "audio", cap: 100 * MB },

  "video/mp4": { mime: "video/mp4", block: "video", cap: 100 * MB },
  "video/mpeg": { mime: "video/mpeg", block: "video", cap: 100 * MB },
  "video/mov": { mime: "video/mov", block: "video", cap: 100 * MB },
  "video/avi": { mime: "video/avi", block: "video", cap: 100 * MB },
  "video/webm": { mime: "video/webm", block: "video", cap: 100 * MB },
  "video/wmv": { mime: "video/wmv", block: "video", cap: 100 * MB },
  "video/x-flv": { mime: "video/x-flv", block: "video", cap: 100 * MB },
  "video/3gpp": { mime: "video/3gpp", block: "video", cap: 100 * MB },
};

/**
 * File.type is empty or wrong for several accepted types (Safari sends nothing
 * for .heic, Chrome on Windows sends video/x-matroska for .mkv, .mov sometimes
 * arrives empty), so the extension table is the fallback the PRD asks for.
 */
export const MIME_BY_EXT: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  gif: "image/gif",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
  wav: "audio/wav",
  mp3: "audio/mp3",
  aiff: "audio/aiff",
  aac: "audio/aac",
  ogg: "audio/ogg",
  flac: "audio/flac",
  m4a: "audio/m4a",
  opus: "audio/opus",
  l16: "audio/l16",
  alaw: "audio/alaw",
  mulaw: "audio/mulaw",
  mp4: "video/mp4",
  mpeg: "video/mpeg",
  mpg: "video/mpeg",
  mov: "video/mov",
  avi: "video/avi",
  webm: "video/webm",
  wmv: "video/wmv",
  flv: "video/x-flv",
  "3gp": "video/3gpp",
};

export const ACCEPT_ATTRIBUTE = Object.keys(TYPE_RULES).join(",");

export type FileCheck =
  | { ok: true; meta: FileMeta }
  | { ok: false; code: "unsupported_media_type" | "file_too_large"; message: string };

function extensionOf(name: string) {
  const match = /\.([a-z0-9]+)$/i.exec(name.trim());
  return match ? match[1].toLowerCase() : "";
}

export function resolveMimeType(name: string, declared: string) {
  const clean = (declared || "").split(";")[0].trim().toLowerCase();
  if (clean && TYPE_RULES[clean]) return clean;
  const byExt = MIME_BY_EXT[extensionOf(name)];
  return byExt && TYPE_RULES[byExt] ? byExt : null;
}

export const UNSUPPORTED_COPY = `This file type isn't supported.

Decisions takes PDF, PNG, JPEG, WebP, HEIC, HEIF, GIF, BMP and TIFF images,
WAV, MP3, M4A, AAC, OGG, FLAC, Opus, AIFF and WebM audio, and
MP4, MOV, WebM, AVI, MPEG, WMV and 3GPP video.

Convert the file to one of those and try again. Nothing was uploaded.`;

/** Checks the type first, then the size cap for that type. Never uploads. */
export function checkFile(input: { name: string; size: number; type: string }): FileCheck {
  const mime = resolveMimeType(input.name, input.type);
  if (!mime) {
    return { ok: false, code: "unsupported_media_type", message: UNSUPPORTED_COPY };
  }
  const rule = TYPE_RULES[mime];
  if (input.size === 0) {
    return {
      ok: false,
      code: "unsupported_media_type",
      message: "This file is empty.\n\nPick a file with something in it. Nothing was uploaded.",
    };
  }
  if (input.size > rule.cap) {
    const size = (input.size / MB).toFixed(1);
    const cap = rule.cap / MB;
    const noun = rule.block === "document" ? "PDF" : "file";
    return {
      ok: false,
      code: "file_too_large",
      message: `This ${noun} is ${size} MB. The limit for a ${noun} is ${cap} MB.\n\n${
        rule.block === "document"
          ? "Split it into two PDFs and run each one separately."
          : "Trim it down and try again."
      } Nothing was uploaded.`,
    };
  }
  const meta: FileMeta = {
    name: input.name,
    size: input.size,
    mimeType: mime,
    block: rule.block,
  };
  return { ok: true, meta };
}
