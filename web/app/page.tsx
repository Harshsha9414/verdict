"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ACCEPT_ATTRIBUTE } from "@/lib/files";
import { useVerdict } from "@/lib/store";
import {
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
  { kind: "Yes / No", value: "Yes", pct: 93, left: "confidence", right: "93%" },
  { kind: "Single choice", value: "30 to 60 days", pct: 88, left: "confidence", right: "88%" },
  { kind: "Rubric", value: "3 of 4 · Severe", pct: 71, left: "expected 2.41", right: "71%" },
];

const FORMATS = ["PDF · 50 MB", "Images", "Audio", "Video · 100 MB"];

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
    dirty,
    loadPreset,
  } = useVerdict();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [sampleLoading, setSampleLoading] = useState(false);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [pendingSample, setPendingSample] = useState(false);

  const estimate = file ? estimateFileTokens(file, resolution) : null;
  const level = estimate ? estimateLevel(estimate.tokens) : "ok";
  const share = estimate ? Math.min(100, (estimate.tokens / HARD_STOP_TOKENS) * 100) : 0;

  const onPick = (picked: File | null | undefined) => {
    if (picked) setFile(picked);
  };

  const metaLine = file
    ? [
        BLOCK_LABEL[file.block],
        estimate?.pages ? `${estimate.pages} pages` : null,
        file.durationSec ? `${file.durationSec.toFixed(1)} s` : null,
        formatBytes(file.size),
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  const loadSample = async () => {
    setSampleLoading(true);
    setSampleError(null);
    try {
      const response = await fetch("/sample-lease.pdf");
      if (!response.ok) throw new Error("sample unavailable");
      const blob = await response.blob();
      const picked = new File([blob], "sample-lease.pdf", { type: "application/pdf" });
      setFile(picked);
      loadPreset("rental");
      router.push("/questions");
    } catch {
      setSampleError("The sample lease could not be loaded. Choose a file instead.");
    } finally {
      setSampleLoading(false);
    }
  };

  const onSample = () => {
    if (dirty && rows.length > 0) {
      setPendingSample(true);
      return;
    }
    void loadSample();
  };

  return (
    <Shell step={1}>
      <section className="screen-enter mx-auto w-full max-w-[1120px] px-[22px] pb-10 pt-[72px] wide:px-10">
        <div className="grid grid-cols-1 items-start gap-12 wide:grid-cols-[minmax(0,1fr)_340px] wide:gap-16">
          <div>
            <p className="eyebrow">01 — The document</p>
            <h1 className="mb-5 mt-[18px] font-serif text-[clamp(40px,5.2vw,64px)] font-normal leading-[1.04] tracking-[-0.025em] text-ink">
              One file in.
              <br />
              <em className="text-accent">A typed answer</em> for every question.
            </h1>
            <p className="max-w-[540px] text-[17px] leading-[1.6] text-ink-2">
              Verdict reads a single document and answers up to a thousand closed questions in one pass: yes
              or no, one option from a list, or a rubric score. Each with a confidence.
            </p>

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
              role="button"
              tabIndex={0}
              aria-label={file ? `Replace ${file.name}` : "Choose a document"}
              onClick={() => inputRef.current?.click()}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  inputRef.current?.click();
                }
              }}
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
                "drop-zone mt-10 cursor-pointer rounded-[18px] border border-dashed px-3 py-11 text-center transition-colors sm:px-6",
                file
                  ? "border-solid border-accent"
                  : dragging
                    ? "border-solid border-accent"
                    : "border-line-2 hover:border-solid hover:border-accent"
              )}
            >
              <div className="doc-icon mx-auto mb-[18px]" aria-hidden="true" />
              <p className="break-words [overflow-wrap:anywhere] font-serif text-[22px] font-normal leading-tight text-ink">
                {file ? file.name : "Drop a document here"}
              </p>
              <p className="mt-1.5 break-words text-[13px] text-mute">
                {file
                  ? `Ready · ${metaLine} · click to replace`
                  : "or click to browse · leaves your machine only when you run"}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-0.5 sm:gap-2">
                {FORMATS.map((format) => (
                  <span
                    key={format}
                    className="rounded-full border border-line px-1 py-1 text-[10.5px] leading-none text-ink-2 sm:px-2.5 sm:text-[11px]"
                  >
                    {format}
                  </span>
                ))}
              </div>
            </div>

            {fileError && (
              <div role="alert" className="mt-5 rounded-[8px] bg-accent-soft px-4 py-3">
                <p className="text-[10.5px] font-medium uppercase tracking-[0.1em] text-accent">
                  Not uploaded
                </p>
                <p className="mt-1.5 whitespace-pre-line text-[12.5px] leading-[1.65] text-ink">
                  {fileError.message}
                </p>
              </div>
            )}

            {estimate && file && (
              <div className="mt-5 space-y-2">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px] text-mute">
                  <p>
                    ≈{" "}
                    <span
                      className={cn(
                        "tnum font-medium",
                        level === "ok" ? "text-ink-2" : "text-accent"
                      )}
                    >
                      {formatNumber(estimate.tokens)}
                    </span>{" "}
                    tokens · {share.toFixed(1)}% of the {formatNumber(HARD_STOP_TOKENS)} limit
                  </p>
                  {file.block === "document" && (
                    <div className="flex items-center gap-2">
                      <span className="text-[10.5px] font-medium uppercase tracking-[0.12em]">
                        Resolution
                      </span>
                      <ToggleGroup
                        type="single"
                        aria-label="PDF resolution"
                        value={resolution}
                        onValueChange={(value) => value && setResolution(value as Resolution)}
                      >
                        <ToggleGroupItem value="medium">Medium</ToggleGroupItem>
                        <ToggleGroupItem value="low">Low</ToggleGroupItem>
                      </ToggleGroup>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={clearFile}
                    className="ml-auto text-[11.5px] text-mute underline decoration-line-2 underline-offset-4 transition-colors hover:text-ink"
                  >
                    Remove file
                  </button>
                </div>
                <p className="text-[11.5px] leading-[1.6] text-mute">
                  {estimate.note}
                  {file.block === "document" &&
                    " · Low roughly halves the page cost; fine print gets harder to read."}
                </p>
                {level === "warn" && (
                  <p className="text-[11.5px] leading-[1.6] text-accent">
                    This one call uses most of the free-tier minute of tokens. It will run; the next
                    request in the same minute will not.
                  </p>
                )}
                {level === "stop" && (
                  <p className="text-[11.5px] leading-[1.6] text-accent">
                    {formatNumber(estimate.tokens)} tokens is past the{" "}
                    {formatNumber(HARD_STOP_TOKENS)} hard stop. Split the file; it is not truncated
                    here, because a shortened contract gives confident answers about clauses that were
                    cut.
                  </p>
                )}
              </div>
            )}

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Button
                type="button"
                disabled={!file || level === "stop"}
                onClick={() => router.push("/questions")}
              >
                Continue to questions →
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={sampleLoading}
                onClick={onSample}
              >
                {sampleLoading ? "Loading sample…" : "Try the sample lease"}
              </Button>
            </div>
            {sampleError && <p className="mt-3 text-[12px] text-accent">{sampleError}</p>}
            <p className="mt-[18px] text-[12px] text-mute">One request. Then the bytes are dropped.</p>
          </div>

          <aside>
            <h3 className="mb-4 text-[11px] font-medium uppercase leading-none tracking-[0.16em] text-mute">
              What comes back
            </h3>
            <div className="card">
              {COMES_BACK.map((item) => (
                <div
                  key={item.kind}
                  className="border-b border-line px-6 py-[22px] last:border-b-0"
                >
                  <small className="block text-[10px] font-medium uppercase leading-none tracking-[0.16em] text-mute">
                    {item.kind}
                  </small>
                  <div className="my-3 font-serif text-[22px] font-normal leading-[1.2] text-ink">
                    {item.value}
                  </div>
                  <div className="h-[3px] overflow-hidden rounded-[3px] bg-line">
                    <i className="block h-full bg-ink" style={{ width: `${item.pct}%` }} />
                  </div>
                  <div className="mt-2 flex justify-between font-mono text-[11px] text-mute">
                    <span>{item.left}</span>
                    <span>{item.right}</span>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-5 font-serif text-[15px] italic leading-[1.5] text-ink-2">
              No prose, no summary. Just a type, a value, and how sure.
            </p>
          </aside>
        </div>
      </section>

      {pendingSample && (
        <ConfirmDialog
          eyebrow="Sample lease"
          title="Load the sample lease?"
          confirmLabel="Replace & load sample"
          cancelLabel="Keep my edits"
          onCancel={() => setPendingSample(false)}
          onConfirm={() => {
            setPendingSample(false);
            void loadSample();
          }}
        >
          The sample lease comes with the rental agreement preset. Loading it replaces your{" "}
          {rows.length} edited {rows.length === 1 ? "question" : "questions"} and the current file.
        </ConfirmDialog>
      )}
    </Shell>
  );
}
