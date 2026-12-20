"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { QuestionRow } from "@/components/question-row";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { compileRows, MAX_QUESTIONS, validateRows } from "@/lib/compile";
import { PRESETS, presetById } from "@/lib/presets";
import { useVerdict } from "@/lib/store";
import {
  estimateFileTokens,
  estimateLevel,
  estimateQuestionTokens,
  HARD_STOP_TOKENS,
} from "@/lib/tokens";
import { cn, formatNumber } from "@/lib/utils";

const ADD_BUTTONS: { type: "noul" | "choice" | "score"; label: string }[] = [
  { type: "noul", label: "+ Yes / No" },
  { type: "choice", label: "+ Single choice" },
  { type: "score", label: "+ Rubric" },
];

export default function QuestionsPage() {
  const router = useRouter();
  const {
    file,
    rows,
    addRow,
    loadPreset,
    presetId,
    dirty,
    resolution,
    setResolution,
    submit,
    status,
  } = useVerdict();
  const [pendingPreset, setPendingPreset] = useState<string | null>(null);

  const compiled = compileRows(rows);
  const issues = validateRows(rows);
  const fileTokens = file ? estimateFileTokens(file, resolution).tokens : 0;
  const questionTokens = estimateQuestionTokens(compiled);
  const total = fileTokens + questionTokens;
  const level = estimateLevel(total);
  const share = Math.min(100, (compiled.length / MAX_QUESTIONS) * 100);

  const blockReason = !file
    ? "No document yet"
    : rows.length === 0
      ? "Add at least one question."
      : issues.length > 0
        ? issues[0].message
        : level === "stop"
          ? `Past the ${formatNumber(HARD_STOP_TOKENS)} token hard stop.`
          : null;

  const warning =
    blockReason ??
    (level === "warn"
      ? "Most of the token window — the next call this minute may fail."
      : null);

  const warnAction: { label: string; onClick: () => void } | null = !file
    ? { label: "Add one", onClick: () => router.push("/") }
    : level === "stop" && blockReason
      ? file.block === "document" && resolution === "medium"
        ? { label: "Use low", onClick: () => setResolution("low") }
        : { label: "Change file", onClick: () => router.push("/") }
      : null;

  const applyPreset = (id: string) => {
    loadPreset(id);
  };

  const onPresetClick = (id: string) => {
    if (dirty && rows.length > 0) {
      setPendingPreset(id);
      return;
    }
    applyPreset(id);
  };

  const pendingName = pendingPreset ? presetById(pendingPreset)?.name ?? null : null;

  const run = () => {
    void submit();
    router.push("/results");
  };

  const runDisabled = Boolean(blockReason) || status === "running";

  return (
    <Shell step={2}>
      <section className="screen-enter mx-auto w-full max-w-[1120px] px-[22px] pb-10 pt-[72px] wide:px-10">
        <div className="grid grid-cols-1 items-start gap-12 wide:grid-cols-[minmax(0,1fr)_340px] wide:gap-16">
          <div>
            <p className="eyebrow">02 — The questions</p>
            <h1 className="mb-5 mt-[18px] font-serif text-[clamp(40px,5.2vw,64px)] font-normal leading-[1.04] tracking-[-0.025em] text-ink">
              Ask what you
              <br />
              <em className="text-accent">need to know.</em>
            </h1>
            <p className="max-w-[540px] text-[17px] leading-[1.6] text-ink-2">
              One row per question. Answers return in the same order, keyed to each row.
            </p>

            <div className="mb-7 mt-9 flex flex-wrap items-center gap-2">
              <h3 className="mr-2 text-[11px] font-medium uppercase leading-none tracking-[0.16em] text-mute">
                Start from
              </h3>
              {PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.blurb}
                  aria-pressed={presetId === preset.id}
                  onClick={() => onPresetClick(preset.id)}
                  className={cn(
                    "rounded-full border px-4 py-2 text-[13px] leading-none transition-colors",
                    presetId === preset.id
                      ? "border-ink bg-ink text-paper"
                      : "border-line-2 text-ink-2 hover:border-ink hover:text-ink"
                  )}
                >
                  {preset.name}
                </button>
              ))}
            </div>

            <div>
              {rows.map((row, index) => {
                const issue = issues.find((item) => item.rowId === row.id);
                return (
                  <div key={row.id}>
                    <QuestionRow row={row} index={index} />
                    {issue && (
                      <p className="-mt-1.5 mb-3.5 px-1 text-[11.5px] text-accent">{issue.message}</p>
                    )}
                  </div>
                );
              })}

              {rows.length === 0 && (
                <div className="drop-zone mb-3.5 rounded-[14px] border border-dashed border-line-2 px-6 py-12 text-center">
                  <p className="font-serif text-[19px] leading-tight text-ink">No questions yet.</p>
                  <p className="mx-auto mt-1.5 max-w-[40ch] text-[12px] leading-[1.6] text-mute">
                    Start from a preset above, or add a row below. Every row compiles to one question
                    in the request.
                  </p>
                </div>
              )}
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <h3 className="mr-1.5 text-[11px] font-medium uppercase leading-none tracking-[0.16em] text-mute">
                Add
              </h3>
              {ADD_BUTTONS.map((item) => (
                <button
                  key={item.type}
                  type="button"
                  onClick={() => addRow(item.type)}
                  className="rounded-[10px] border border-dashed border-line-2 px-4 py-2.5 text-[13px] leading-none text-ink-2 transition-colors hover:border-ink hover:text-ink"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <aside>
            <div className="card p-7 wide:sticky wide:top-24">
              <h3 className="mb-4 text-[11px] font-medium uppercase leading-none tracking-[0.16em] text-mute">
                Questions used
              </h3>
              <div className="font-serif text-[64px] font-normal leading-none tracking-[-0.03em] text-ink">
                {compiled.length}
                <small className="ml-1.5 font-sans text-[14px] text-mute">
                  of {formatNumber(MAX_QUESTIONS)}
                </small>
              </div>
              <div className="mb-[22px] mt-4 h-1 overflow-hidden rounded bg-line">
                <i
                  className="block h-full rounded bg-accent"
                  style={{ width: `${Math.max(1, share)}%` }}
                />
              </div>

              <dl className="text-[13px]">
                <div className="flex justify-between gap-4 border-t border-line py-2.5">
                  <dt className="shrink-0 text-mute">Document</dt>
                  <dd className="max-w-[62%] truncate text-right font-medium text-ink">
                    {file ? file.name : "None"}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 border-t border-line py-2.5">
                  <dt className="text-mute">Rows</dt>
                  <dd className="font-medium text-ink">{rows.length}</dd>
                </div>
                <div className="flex justify-between gap-4 border-t border-line py-2.5">
                  <dt className="text-mute">Est. tokens</dt>
                  <dd className="tnum font-medium text-ink">{formatNumber(total)}</dd>
                </div>
              </dl>

              <Button
                type="button"
                className="mt-[22px] w-full"
                disabled={runDisabled}
                onClick={run}
              >
                {status === "running" ? "Running…" : "Run checklist"}
              </Button>

              {warning && (
                <div className="mt-3 flex items-start justify-between gap-3 rounded-[8px] bg-accent-soft px-3 py-2.5 text-[12px] leading-[1.5] text-accent">
                  <span>{warning}</span>
                  {warnAction && (
                    <button
                      type="button"
                      onClick={warnAction.onClick}
                      className="shrink-0 underline underline-offset-2 transition-colors hover:text-ink"
                    >
                      {warnAction.label}
                    </button>
                  )}
                </div>
              )}

              <details className="mt-[18px] text-[12px] text-mute">
                <summary className="select-none">Keys sent</summary>
                {compiled.length > 0 ? (
                  <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] leading-[1.8] text-ink-2">
                    {compiled.map((question) => question.key).join("\n")}
                  </pre>
                ) : (
                  <p className="mt-2 font-mono text-[11px] text-ink-2">No keys yet.</p>
                )}
              </details>
            </div>
          </aside>
        </div>
      </section>

      {pendingPreset && pendingName && (
        <ConfirmDialog
          eyebrow="Start from"
          title="Replace your edited questions?"
          confirmLabel={`Load ${pendingName}`}
          cancelLabel="Keep my edits"
          onCancel={() => setPendingPreset(null)}
          onConfirm={() => {
            const id = pendingPreset;
            setPendingPreset(null);
            applyPreset(id);
          }}
        >
          The {pendingName} preset replaces the {rows.length} edited{" "}
          {rows.length === 1 ? "question" : "questions"} you wrote. This can&apos;t be undone.
        </ConfirmDialog>
      )}
    </Shell>
  );
}
