"use client";

import { useRouter } from "next/navigation";
import { PageIntro, Shell } from "@/components/shell";
import { QuestionRow } from "@/components/question-row";
import { Button } from "@/components/ui/button";
import { compileRows, validateRows, MAX_QUESTIONS } from "@/lib/compile";
import { PRESETS } from "@/lib/presets";
import { useVerdict } from "@/lib/store";
import { estimateFileTokens, estimateLevel, estimateQuestionTokens } from "@/lib/tokens";
import { cn, formatBytes, formatNumber } from "@/lib/utils";

export default function QuestionsPage() {
  const router = useRouter();
  const { file, rows, addRow, loadPreset, presetId, resolution, submit, status } = useVerdict();

  const compiled = compileRows(rows);
  const issues = validateRows(rows);
  const fileTokens = file ? estimateFileTokens(file, resolution).tokens : 0;
  const questionTokens = estimateQuestionTokens(compiled);
  const total = fileTokens + questionTokens;
  const level = estimateLevel(total);
  const share = Math.min(100, (compiled.length / MAX_QUESTIONS) * 100);

  const disabledReason = !file
    ? "Add a file on the first screen."
    : rows.length === 0
      ? "Add at least one question."
      : issues.length > 0
        ? issues[0].message
        : level === "stop"
          ? "The estimate is past the 240,000 hard stop. Use low resolution or split the file."
          : null;

  const run = () => {
    void submit();
    router.push("/results");
  };

  return (
    <Shell step={2}>
      <div className="mx-auto w-full max-w-[1120px] px-5 md:px-10">
        <PageIntro
          step="02 · Questions"
          title="Ask what you need to know."
          lede="One row per question. Answers come back under the row you wrote, in the order you wrote them, keyed by the row's own id."
        />

        <div className="mt-8 flex flex-wrap items-center gap-2">
          <span className="label mr-1">Presets</span>
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => loadPreset(preset.id)}
              className={cn(
                "rounded-[6px] border px-2.5 py-1 text-[11.5px] transition-colors",
                presetId === preset.id
                  ? "border-ink/25 bg-panel text-ink"
                  : "border-line text-ink-2 hover:border-line-strong hover:text-ink"
              )}
            >
              {preset.name}
            </button>
          ))}
          <span className="text-[11px] text-ink-3">Loads editable rows, nothing locked.</span>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-12 pb-2 md:grid-cols-12 md:gap-14">
          <div className="md:col-span-7">
            <div className="space-y-3">
              {rows.map((row, index) => {
                const issue = issues.find((item) => item.rowId === row.id);
                return (
                  <div key={row.id}>
                    <QuestionRow row={row} index={index} />
                    {issue && <p className="mt-1.5 pl-1 text-[11px] text-accent">{issue.message}</p>}
                  </div>
                );
              })}

              {rows.length === 0 && (
                <div className="rounded-[6px] border border-dashed border-line-strong bg-panel/60 px-6 py-14 text-center">
                  <p className="text-[14px] text-ink">No questions yet.</p>
                  <p className="mx-auto mt-1.5 max-w-[40ch] text-[12px] leading-[1.6] text-ink-3">
                    Start from a preset above, or add a row below. Every row compiles to one question in the
                    request.
                  </p>
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="label mr-1">Add</span>
              <Button variant="outline" size="sm" onClick={() => addRow("noul")}>
                Yes / no
              </Button>
              <Button variant="outline" size="sm" onClick={() => addRow("choice")}>
                Single choice
              </Button>
              <Button variant="outline" size="sm" onClick={() => addRow("score")}>
                Rubric score
              </Button>
            </div>
          </div>

          <aside className="md:col-span-4 md:col-start-9">
            <div className="md:sticky md:top-8">
              <div className="border-t border-line pt-5">
                <div className="flex items-baseline justify-between">
                  <p className="label">Questions used</p>
                  <p className="tnum text-[11px] text-ink-3">of {formatNumber(MAX_QUESTIONS)}</p>
                </div>
                <p className="tnum mt-2 text-[27px] font-medium leading-none tracking-[-0.03em] text-ink">
                  {compiled.length}
                </p>
                <div className="mt-3 h-[3px] w-full bg-line-strong/70">
                  <div className="h-full bg-ink" style={{ width: `${Math.max(2, share)}%` }} />
                </div>
                <p className="tnum mt-2 text-[11.5px] text-ink-3">
                  {rows.length} {rows.length === 1 ? "row" : "rows"} · {compiled.length} questions after compiling
                </p>
              </div>

              <dl className="mt-6 divide-y divide-line border-y border-line">
                <div className="flex items-start justify-between gap-4 py-3">
                  <dt className="text-[11.5px] text-ink-3">File</dt>
                  <dd className="line-clamp-2 max-w-[70%] break-words text-right text-[11.5px] leading-[1.4] text-ink">
                    {file ? file.name : "None"}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-4 py-3">
                  <dt className="text-[11.5px] text-ink-3">Size</dt>
                  <dd className="tnum text-[11.5px] text-ink">{file ? formatBytes(file.size) : "—"}</dd>
                </div>
                <div className="flex items-start justify-between gap-4 py-3">
                  <dt className="text-[11.5px] text-ink-3">Estimate</dt>
                  <dd className="tnum text-right text-[11.5px] text-ink">
                    {formatNumber(total)} tokens
                    <span className="mt-0.5 block text-[10.5px] text-ink-3">
                      {formatNumber(fileTokens)} file · {formatNumber(questionTokens)} questions
                    </span>
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-4 py-3">
                  <dt className="text-[11.5px] text-ink-3">Resolution</dt>
                  <dd className="text-[11.5px] text-ink">{resolution === "low" ? "Low" : "Medium"}</dd>
                </div>
              </dl>

              <Button size="lg" className="mt-6 w-full" disabled={Boolean(disabledReason)} onClick={run}>
                {status === "running" ? "Running" : "Run checklist"}
              </Button>
              <p
                className={cn(
                  "mt-2 text-[11.5px] leading-[1.6]",
                  disabledReason ? "text-accent" : "text-ink-3"
                )}
              >
                {disabledReason ?? "One request, one call. The bytes are dropped when it ends."}
              </p>

              {compiled.length > 0 && (
                <div className="mt-7 border-t border-line pt-4">
                  <div className="flex items-baseline justify-between">
                    <p className="label">Keys sent</p>
                    <p className="tnum text-[10.5px] text-ink-3">{compiled.length} keys</p>
                  </div>
                  <ul className="mt-2.5 space-y-1">
                    {compiled.map((question) => (
                      <li key={question.key} className="truncate font-mono text-[10.5px] leading-[1.5] text-ink-3">
                        {question.key}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    </Shell>
  );
}
