"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Shell } from "@/components/shell";
import { VerdictRow } from "@/components/verdict-rows";
import { Button } from "@/components/ui/button";
import { compileRows } from "@/lib/compile";
import { buildViews, summarise } from "@/lib/results";
import { useVerdict } from "@/lib/store";
import { estimateFileTokens } from "@/lib/tokens";
import { formatBytes, formatNumber } from "@/lib/utils";

const BLOCK_LABEL: Record<string, string> = {
  document: "PDF",
  image: "Image",
  audio: "Audio",
  video: "Video",
};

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
        <div className="mx-auto w-full max-w-[560px] px-5 pt-20 md:pt-28">
          <p className="label">03 · Results</p>
          <h1 className="mt-3 text-[24px] font-medium tracking-[-0.025em] text-ink">
            The run did not complete.
          </h1>
          <p className="mt-3 text-[13.5px] leading-[1.65] text-ink-2">{error.message}</p>
          <p className="tnum mt-2 text-[11.5px] text-ink-3">{error.code}</p>
          <div className="mt-7 flex gap-2">
            <Button onClick={() => router.push("/questions")}>Back to questions</Button>
            <Button variant="outline" onClick={() => router.push("/")}>
              Change the file
            </Button>
          </div>
        </div>
      </Shell>
    );
  }

  if (!run) {
    return (
      <Shell step={3}>
        <div className="mx-auto w-full max-w-[520px] px-5 pt-24 text-center md:pt-32">
          <p className="label">03 · Results</p>
          <p className="mt-4 text-[16px] text-ink">Nothing has run yet.</p>
          <p className="mx-auto mt-2 max-w-[36ch] text-[12.5px] leading-[1.65] text-ink-3">
            Pick a file, write the questions, run the checklist. One row per question lands here, with the answer and
            the confidence beside it.
          </p>
          <Button className="mt-7" onClick={() => router.push("/")}>
            Start with a file
          </Button>
        </div>
      </Shell>
    );
  }

  const copy = async () => {
    const json = JSON.stringify({ answers: run.answers, usage: run.usage, elapsed_ms: run.elapsed_ms }, null, 2);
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

  return (
    <Shell step={3}>
      <div className="mx-auto w-full max-w-[1120px] px-5 md:px-10">
        <div className="pt-12 md:pt-16">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="label">03 · Results</p>
              <h1 className="mt-3 max-w-[34ch] text-[22px] font-medium leading-[1.25] tracking-[-0.025em] text-ink md:text-[26px]">
                {run.file.name}
              </h1>
              <p className="tnum mt-2 text-[11.5px] text-ink-3">
                {BLOCK_LABEL[run.file.block]} · {formatBytes(run.file.size)} · {summary.total} questions ·{" "}
                {formatNumber(usage?.total_input_tokens ?? 0)} input tokens · {(run.elapsed_ms / 1000).toFixed(2)} s
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={copy}>
                {copied ? "Copied" : copyFailed ? "Copy failed" : "Copy JSON"}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => router.push("/questions")}>
                Edit questions
              </Button>
            </div>
          </div>

          <p className="mt-6 max-w-[62ch] text-[12.5px] leading-[1.6] text-ink-2">
            {summary.below > 0 ? (
              <>
                <span className="text-accent">{summary.below}</span> of {summary.total} answers came back below 0.70
                confidence. The bars show the probability mass behind each one, so a close call is visible rather
                than hidden.
              </>
            ) : (
              <>
                All {summary.total} answers came back at or above 0.70 confidence. The bars show the probability mass
                behind each one.
              </>
            )}
          </p>
        </div>

        <div className="mt-9 hidden grid-cols-12 gap-x-8 border-y border-line py-2.5 md:grid">
          <p className="label col-span-5">Question</p>
          <p className="label col-span-4">Answer</p>
          <p className="label col-span-3 text-right">Confidence</p>
        </div>

        <div className="divide-y divide-line border-b border-line md:border-t-0">
          {views.map((view) => (
            <VerdictRow
              key={view.id}
              view={view}
              expanded={expanded.includes(view.id)}
              onToggle={() =>
                setExpanded((current) =>
                  current.includes(view.id) ? current.filter((id) => id !== view.id) : [...current, view.id]
                )
              }
            />
          ))}
        </div>

        <div className="mt-7 flex flex-col gap-1.5 md:flex-row md:items-baseline md:justify-between">
          <p className="tnum text-[11.5px] text-ink-3">
            {formatNumber(usage?.total_input_tokens ?? 0)} input tokens ({modalities}) ·{" "}
            {formatNumber(usage?.total_output_tokens ?? 0)} output
          </p>
          <p className="tnum text-[11.5px] text-ink-3">
            Elapsed {formatNumber(run.elapsed_ms)} ms, measured by the proxy ·{" "}
            <span className="whitespace-nowrap">gemini-decision-2</span>
          </p>
        </div>
      </div>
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
      <div className="mx-auto w-full max-w-[1120px] px-5 md:px-10">
        <div className="pt-12 md:pt-16">
          <p className="label">03 · Results</p>
          <h1 className="mt-3 max-w-[34ch] text-[22px] font-medium leading-[1.25] tracking-[-0.025em] text-ink md:text-[26px]">
            {name}
          </h1>
          <p className="tnum mt-2 text-[11.5px] text-ink-3">{meta}</p>

          <div className="mt-9 h-[2px] w-full overflow-hidden bg-line">
            <div className="sweep h-full w-1/3 bg-ink" />
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <p className="text-[11.5px] text-ink-2">Reading the file and the questions in one request.</p>
            <p className="tnum text-[11.5px] text-ink-3">{seconds.toFixed(1)} s</p>
          </div>
        </div>

        <div className="mt-10 divide-y divide-line border-y border-line" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((index) => (
            <div key={index} className="grid gap-y-4 py-6 md:grid-cols-12 md:gap-x-8 md:py-7">
              <div className="space-y-2.5 md:col-span-5 md:pr-6">
                <div className="h-3 w-[86%] bg-line" />
                <div className="h-2.5 w-14 bg-line/70" />
              </div>
              <div className="space-y-2.5 md:col-span-4">
                <div className="h-4 w-24 bg-line" />
                <div className="h-2 w-40 bg-line/70" />
              </div>
              <div className="space-y-2.5 md:col-span-3">
                <div className="h-2.5 w-9 bg-line md:ml-auto" />
                <div className="h-[2px] w-full bg-line/70" />
              </div>
            </div>
          ))}
        </div>
        <p className="mt-6 text-[11.5px] text-ink-3">
          A 40 page PDF is a quarter of the context window. Nothing is streamed, so the answers arrive together.
        </p>
      </div>
    </Shell>
  );
}
