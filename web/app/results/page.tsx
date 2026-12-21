"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Shell } from "@/components/shell";
import { VerdictRow } from "@/components/verdict-rows";
import { Button } from "@/components/ui/button";
import { compileRows } from "@/lib/compile";
import { buildViews, CONFIDENCE_FLOOR, summarise } from "@/lib/results";
import { useVerdict } from "@/lib/store";
import { estimateFileTokens } from "@/lib/tokens";
import { formatBytes, formatNumber } from "@/lib/utils";

const BLOCK_LABEL: Record<string, string> = {
  document: "PDF",
  image: "Image",
  audio: "Audio",
  video: "Video",
};

const NUMBER_WORDS = [
  "Zero",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
  "Twenty",
];

function countWord(value: number) {
  return value <= 20 ? NUMBER_WORDS[value] : formatNumber(value);
}

export default function ResultsPage() {
  const router = useRouter();
  const { run, status, error, file, rows, resolution } = useVerdict();
  const [expanded, setExpanded] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  const views = useMemo(() => (run ? buildViews(run) : []), [run]);
  const summary = useMemo(() => summarise(views), [views]);

  if (status === "running") {
    const estimate = file ? estimateFileTokens(file, resolution) : null;
    return (
      <RunningView
        name={file?.name ?? "Your file"}
        meta={[
          file ? BLOCK_LABEL[file.block] : null,
          estimate?.pages ? `${estimate.pages} pages` : null,
          file ? formatBytes(file.size) : null,
          `${compileRows(rows).length} questions`,
        ]
          .filter(Boolean)
          .join(" · ")}
      />
    );
  }

  if (status === "error" && error) {
    return (
      <Shell step={3}>
        <section className="screen-enter mx-auto w-full max-w-[1120px] px-[22px] pb-10 pt-[72px] wide:px-10">
          <div className="max-w-[640px]">
            <p className="eyebrow">03 — The verdict</p>
            <h1 className="mb-5 mt-[18px] font-serif text-[clamp(40px,5.2vw,64px)] font-normal leading-[1.04] tracking-[-0.025em] text-ink">
              The run
              <br />
              <em className="text-accent">did not complete.</em>
            </h1>
            <p className="max-w-[540px] break-words text-[17px] leading-[1.6] text-ink-2 [overflow-wrap:anywhere]">
              {error.message}
            </p>
            <p className="mt-2 font-mono text-[11.5px] text-mute">{error.code}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Button onClick={() => router.push("/questions")}>Back to questions</Button>
              <Button variant="ghost" onClick={() => router.push("/")}>
                Change the file
              </Button>
            </div>
          </div>
        </section>
      </Shell>
    );
  }

  if (!run) {
    return (
      <Shell step={3}>
        <section className="screen-enter mx-auto w-full max-w-[1120px] px-[22px] pb-10 pt-[72px] wide:px-10">
          <div className="max-w-[640px]">
            <p className="eyebrow">03 — The verdict</p>
            <h1 className="mb-5 mt-[18px] font-serif text-[clamp(40px,5.2vw,64px)] font-normal leading-[1.04] tracking-[-0.025em] text-ink">
              <em className="text-accent">Nothing</em>
              <br />
              has run yet.
            </h1>
            <p className="max-w-[540px] text-[17px] leading-[1.6] text-ink-2">
              Pick a file, write the questions, run the checklist. One row per question lands here, with
              the answer and the confidence beside it.
            </p>
            <Button className="mt-7" onClick={() => router.push("/")}>
              Start with a file
            </Button>
          </div>
        </section>
      </Shell>
    );
  }

  const copy = async () => {
    const json = JSON.stringify(
      { answers: run.answers, usage: run.usage, elapsed_ms: run.elapsed_ms },
      null,
      2
    );
    try {
      // Rejects on an insecure origin or when the user denies the permission,
      // and an unhandled rejection here leaves the button looking broken.
      await navigator.clipboard.writeText(json);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopyFailed(true);
      setTimeout(() => setCopyFailed(false), 2400);
    }
  };

  const usage = run.usage;
  const modalities = (usage?.input_tokens_by_modality ?? [])
    .map((item) => `${item.modality} ${formatNumber(item.tokens)}`)
    .join(" · ");
  const pages =
    run.file.pages ??
    (run.file.block === "document"
      ? estimateFileTokens(run.file, run.resolution).pages
      : undefined);

  return (
    <Shell step={3}>
      <section className="screen-enter mx-auto w-full max-w-[1120px] px-[22px] pb-10 pt-[72px] wide:px-10">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0">
            <p className="eyebrow">03 — The verdict</p>
            <h1 className="mb-2 mt-[18px] font-serif text-[clamp(40px,5.2vw,64px)] font-normal leading-[1.04] tracking-[-0.025em] text-ink">
              <em className="text-accent">
                {countWord(summary.total)} {summary.total === 1 ? "answer," : "answers,"}
              </em>
              <br />
              one document.
            </h1>
            <p className="break-words text-[17px] leading-[1.6] text-ink-2 [overflow-wrap:anywhere]">
              {run.file.name}
              {pages ? ` · ${pages} pages` : ""} · {formatBytes(run.file.size)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button type="button" variant="ghost" onClick={() => router.push("/questions")}>
              Edit questions
            </Button>
            <Button type="button" onClick={copy}>
              {copied ? "Copied" : copyFailed ? "Copy failed" : "Copy JSON"}
            </Button>
            <span role="status" aria-live="polite" className="sr-only">
              {copied ? "JSON copied to clipboard." : copyFailed ? "Copy failed." : ""}
            </span>
          </div>
        </div>

        <div className="mb-7 mt-10 grid grid-cols-1 gap-px overflow-hidden rounded-[14px] border border-line bg-line min-[700px]:grid-cols-3">
          <div className="bg-card px-6 py-[22px]">
            <b className="block font-serif text-[34px] font-normal leading-none text-ink">
              {summary.total}
            </b>
            <span className="mt-1.5 block text-[12px] text-mute">answers returned</span>
          </div>
          <div className="bg-card px-6 py-[22px]">
            <b className="block font-serif text-[34px] font-normal leading-none text-ink">
              {Math.round(summary.average * 100)}%
            </b>
            <span className="mt-1.5 block text-[12px] text-mute">average confidence</span>
          </div>
          <div className="bg-card px-6 py-[22px]">
            <b className="block font-serif text-[34px] font-normal leading-none text-ink">
              {summary.below}
            </b>
            <span className="mt-1.5 block text-[12px] text-mute">
              below {Math.round(CONFIDENCE_FLOOR * 100)}% · worth a look
            </span>
          </div>
        </div>

        <div>
          {views.map((view, index) => (
            <VerdictRow
              key={view.id}
              view={view}
              index={index}
              expanded={expanded.includes(view.id)}
              onToggle={() =>
                setExpanded((current) =>
                  current.includes(view.id)
                    ? current.filter((id) => id !== view.id)
                    : [...current, view.id]
                )
              }
            />
          ))}
        </div>

        <div className="mt-6 flex flex-col gap-1.5 font-mono text-[11px] leading-[1.8] text-mute md:flex-row md:items-baseline md:justify-between">
          <p className="tnum">
            {formatNumber(usage?.total_input_tokens ?? 0)} input tokens ({modalities || "—"})
          </p>
          <p className="tnum">
            Elapsed {formatNumber(run.elapsed_ms)} ms, measured by the proxy · gemini-decision-2
          </p>
        </div>
      </section>
    </Shell>
  );
}

function RunningView({ name, meta }: { name: string; meta: string }) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setSeconds((value) => value + 0.1), 100);
    return () => clearInterval(timer);
  }, []);

  return (
    <Shell step={3}>
      <section
        aria-busy="true"
        className="screen-enter mx-auto w-full max-w-[1120px] px-[22px] pb-10 pt-[72px] wide:px-10"
      >
        <p className="eyebrow">03 — The verdict</p>
        <h1 className="mb-2 mt-[18px] font-serif text-[clamp(40px,5.2vw,64px)] font-normal leading-[1.04] tracking-[-0.025em] text-ink">
          <em className="text-accent">Reading the file,</em>
          <br />
          one request.
        </h1>
        <p className="break-words text-[17px] leading-[1.6] text-ink-2 [overflow-wrap:anywhere]">
          {name} · {meta}
        </p>

        <div className="mt-6 h-[3px] w-full overflow-hidden rounded bg-line">
          <div className="sweep h-full w-1/3 bg-accent" />
        </div>
        <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p role="status" aria-live="polite" className="text-[12px] text-mute">
            Reading the file and the questions in one request. Nothing is streamed, so the answers
            arrive together.
          </p>
          <p className="tnum shrink-0 font-mono text-[12px] text-mute" aria-hidden="true">
            {seconds.toFixed(1)} s
          </p>
        </div>

        <div className="mt-8" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((index) => (
            <div
              key={index}
              className="grid grid-cols-[30px_minmax(0,1fr)] gap-x-5 border-t border-line px-1 py-6 min-[700px]:grid-cols-[40px_minmax(0,1fr)_220px] min-[700px]:items-center"
            >
              <div className="h-6 w-7 rounded bg-line/80" />
              <div className="space-y-2.5">
                <div className="h-4 w-[72%] rounded bg-line/80" />
                <div className="h-2.5 w-16 rounded bg-line/60" />
              </div>
              <div className="col-start-2 mt-2 min-[700px]:col-start-auto min-[700px]:mt-0">
                <div className="h-2.5 w-20 rounded bg-line/80 min-[700px]:ml-auto" />
                <div className="mt-2 h-[3px] w-full rounded bg-line/70" />
              </div>
            </div>
          ))}
        </div>

        <p className="mt-6 font-serif text-[12px] italic text-mute">
          A 40 page PDF is a quarter of the context window.
        </p>
      </section>
    </Shell>
  );
}
