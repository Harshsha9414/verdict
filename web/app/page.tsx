"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Shell, PageIntro } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ACCEPT_ATTRIBUTE } from "@/lib/files";
import { useVerdict } from "@/lib/store";
import {
  CONTEXT_WINDOW,
  estimateFileTokens,
  estimateLevel,
  HARD_STOP_TOKENS,
} from "@/lib/tokens";
import type { Resolution } from "@/lib/types";
import { cn, formatBytes, formatNumber } from "@/lib/utils";

const BLOCK_LABEL: Record<string, string> = {
  document: "PDF",
  image: "Image",
  audio: "Audio",
  video: "Video",
};

const COMES_BACK = [
  { kind: "Yes / no", value: "Yes", meta: "93% likely · confidence 0.93" },
  { kind: "Single choice", value: "30 to 60 days", meta: "88% of the probability · confidence 0.88" },
  { kind: "Rubric score", value: "Level 3 of 4, Severe", meta: "expected 2.41 · confidence 0.71" },
];

export default function UploadPage() {
  const router = useRouter();
  const {
    file,
    fileError,
    setFile,
    clearFile,
    resolution,
    setResolution,
    rows,
    loadPreset,
  } = useVerdict();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const estimate = file ? estimateFileTokens(file, resolution) : null;
  const level = estimate ? estimateLevel(estimate.tokens) : "ok";
  const share = estimate ? Math.min(100, (estimate.tokens / CONTEXT_WINDOW) * 100) : 0;

  const onPick = (picked: File | null | undefined) => {
    if (picked) setFile(picked);
  };

  return (
    <Shell step={1}>
      <div className="mx-auto w-full max-w-[1120px] px-5 md:px-10">
        <PageIntro
          step="01 · Upload"
          title="One file in. A typed answer for every question."
          lede="Verdict reads one document and answers up to a thousand closed-ended questions about it in a single call: yes or no, one option from a fixed list, or a score on a rubric. Every answer comes back with a confidence."
        />

        <div className="mt-11 grid grid-cols-1 gap-14 md:grid-cols-12 md:gap-16">
          <div className="md:col-span-7">
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPT_ATTRIBUTE}
              className="sr-only"
              onChange={(event) => {
                onPick(event.target.files?.[0]);
                event.target.value = "";
              }}
            />

            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                onPick(event.dataTransfer.files?.[0]);
              }}
              className={cn(
                "rounded-[6px] border transition-colors",
                file ? "border-line bg-panel" : "border-dashed",
                !file && (dragging ? "border-ink/45 bg-panel" : "border-line-strong bg-panel/60")
              )}
            >
              {file ? (
                <div className="flex items-start justify-between gap-4 px-4 py-4">
                  <div className="min-w-0">
                    <p className="line-clamp-2 break-words text-[14px] leading-[1.4] text-ink">{file.name}</p>
                    <p className="tnum mt-1 text-[11.5px] text-ink-3">
                      {BLOCK_LABEL[file.block]}
                      {estimate?.pages ? ` · ${estimate.pages} pages` : ""} · {formatBytes(file.size)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 pt-0.5">
                    <button
                      type="button"
                      onClick={() => inputRef.current?.click()}
                      className="text-[11.5px] text-ink-3 transition-colors hover:text-ink"
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      onClick={clearFile}
                      className="text-[11.5px] text-ink-3 transition-colors hover:text-ink"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="flex w-full flex-col items-center justify-center gap-2 px-6 py-16 text-center"
                >
                  <span className="text-[15px] text-ink">
                    Drop a file here, or{" "}
                    <span className="underline decoration-line-strong underline-offset-[5px]">browse</span>
                  </span>
                  <span className="text-[12px] text-ink-3">
                    One file. It leaves your machine only when you run the checklist.
                  </span>
                </button>
              )}
            </div>

            <p className="mt-3 text-[11.5px] leading-[1.7] text-ink-3">
              <span className="text-ink-2">PDF up to 50 MB</span>, images, audio and video up to 100 MB. PNG, JPEG,
              WebP, HEIC, HEIF, GIF, BMP, TIFF · WAV, MP3, M4A, AAC, OGG, FLAC, Opus, AIFF, WebM · MP4, MOV, WebM, AVI,
              MPEG, WMV, 3GPP. Nothing else, and no conversion.
            </p>

            {fileError && (
              <div className="mt-5 border-l-2 border-accent bg-accent-soft/70 px-4 py-3.5">
                <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-accent">Not uploaded</p>
                <p className="mt-1.5 whitespace-pre-line text-[12.5px] leading-[1.65] text-ink">
                  {fileError.message}
                </p>
              </div>
            )}

            {estimate && (
              <div className="mt-7 border-t border-line pt-5">
                <div className="flex items-baseline justify-between">
                  <p className="label">Token estimate</p>
                  <p className="tnum text-[11px] text-ink-3">of {formatNumber(CONTEXT_WINDOW)}</p>
                </div>
                <div className="mt-2.5 flex items-baseline gap-2">
                  <p className="tnum text-[27px] font-medium tracking-[-0.03em] text-ink">
                    {formatNumber(estimate.tokens)}
                  </p>
                  <p className="text-[12px] text-ink-3">tokens</p>
                </div>
                <div className="mt-3 h-[3px] w-full bg-line">
                  <div
                    className={cn("h-full", level === "ok" ? "bg-ink" : "bg-accent")}
                    style={{ width: `${Math.max(1.5, share)}%` }}
                  />
                </div>
                <div className="mt-2 space-y-0.5">
                  <p className="tnum text-[11.5px] text-ink-3">{estimate.note}</p>
                  <p className="tnum text-[11.5px] text-ink-3">
                    {share.toFixed(1)}% of the 262,144 token window
                  </p>
                </div>
                {level === "warn" && (
                  <p className="mt-2 text-[11.5px] leading-[1.6] text-accent">
                    This one call uses most of the free-tier minute of tokens. It will run; the next request in the
                    same minute will not.
                  </p>
                )}
                {level === "stop" && (
                  <p className="mt-2 text-[11.5px] leading-[1.6] text-accent">
                    {formatNumber(estimate.tokens)} tokens is past the {formatNumber(HARD_STOP_TOKENS)} hard stop.
                    Split the file; it is not truncated here, because a shortened contract gives confident answers
                    about clauses that were cut.
                  </p>
                )}

                {file?.block === "document" && (
                  <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
                    <p className="label">Resolution</p>
                    <ToggleGroup
                      type="single"
                      value={resolution}
                      onValueChange={(value) => value && setResolution(value as Resolution)}
                    >
                      <ToggleGroupItem value="medium">Medium</ToggleGroupItem>
                      <ToggleGroupItem value="low">Low</ToggleGroupItem>
                    </ToggleGroup>
                    <p className="text-[11px] text-ink-3">
                      Low roughly halves the page cost. Fine print gets harder to read.
                    </p>
                  </div>
                )}
              </div>
            )}

            <div className="mt-7 border-l-2 border-accent bg-accent-soft/70 px-4 py-3.5">
              <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-accent">Free tier</p>
              <p className="mt-1.5 max-w-[54ch] text-[13px] leading-[1.6] text-ink">
                Google uses what you upload to improve its products. Do not upload anything confidential. A paid API
                key turns this off.
              </p>
            </div>

            <div className="mt-7 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
              <Button
                size="lg"
                disabled={!file || level === "stop"}
                onClick={() => router.push("/questions")}
                className="w-full sm:w-auto"
              >
                Continue to questions
              </Button>
              <Button
                variant="ghost"
                size="lg"
                onClick={() => {
                  if (rows.length === 0) loadPreset("rental");
                  router.push("/questions");
                }}
                className="w-full justify-center sm:w-auto"
              >
                Use the rental agreement example
              </Button>
            </div>
            <p className="mt-3 text-[11.5px] leading-[1.6] text-ink-3">
              Nothing is sent until you run the checklist. One request, then the bytes are dropped.
            </p>
          </div>

          <aside className="md:col-span-4 md:col-start-9">
            <p className="label">What comes back</p>
            <dl className="mt-4 divide-y divide-line border-y border-line">
              {COMES_BACK.map((item) => (
                <div key={item.kind} className="py-4">
                  <dt className="text-[10.5px] uppercase tracking-[0.1em] text-ink-3">{item.kind}</dt>
                  <dd className="mt-1.5 text-[14px] text-ink">{item.value}</dd>
                  <dd className="tnum mt-0.5 text-[11.5px] text-ink-3">{item.meta}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-[11.5px] leading-[1.7] text-ink-3">
              No prose, no summary, no explanation of why. The model returns numbers and option IDs, so every answer
              is a type, a value and a confidence.
            </p>
          </aside>
        </div>
      </div>
    </Shell>
  );
}
