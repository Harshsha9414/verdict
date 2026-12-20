"use client";

import { CONFIDENCE_FLOOR, type VerdictView } from "@/lib/results";
import { cn } from "@/lib/utils";

/** "Moderate: notice over 60 days..." reads as "Moderate" in a tight list. */
function shortLevel(label: string) {
  const [head, ...rest] = label.split(":");
  if (rest.length > 0 && head.length <= 28) return head.trim();
  return label;
}

function Confidence({ value }: { value: number }) {
  const low = value < CONFIDENCE_FLOOR;
  return (
    <div>
      <div className="flex items-baseline justify-between md:justify-end md:gap-2.5">
        <span className="text-[10px] uppercase tracking-[0.09em] text-ink-3 md:hidden">Confidence</span>
        <span className={cn("tnum text-[13px]", low ? "text-accent" : "text-ink")}>{value.toFixed(2)}</span>
      </div>
      <div className="mt-2 h-[2px] w-full bg-line">
        <div
          className={cn("h-full", low ? "bg-accent" : "bg-ink")}
          style={{ width: `${Math.max(2, value * 100)}%` }}
        />
      </div>
      {low && (
        <p className="mt-1.5 text-[10px] uppercase tracking-[0.09em] text-accent md:text-right">Below 0.70</p>
      )}
    </div>
  );
}

function StackedStrip({
  segments,
  winner,
}: {
  segments: { key: string; probability: number }[];
  winner: string;
}) {
  let offset = 0;
  return (
    <div className="relative mt-2.5 h-[4px] w-full max-w-[240px] overflow-hidden bg-line">
      {segments.map((segment) => {
        const left = offset;
        offset += segment.probability * 100;
        return (
          <div
            key={segment.key}
            className={cn("absolute inset-y-0", segment.key === winner ? "bg-ink" : "bg-line-strong")}
            style={{ left: `${left}%`, width: `${segment.probability * 100}%` }}
          />
        );
      })}
    </div>
  );
}

const QUESTION_CELL = "md:col-span-5 md:pr-6";
const ANSWER_CELL = "md:col-span-4";
const CONFIDENCE_CELL = "md:col-span-3";

export function VerdictRow({
  view,
  expanded,
  onToggle,
}: {
  view: VerdictView;
  expanded: boolean;
  onToggle: () => void;
}) {
  if (view.kind === "group") {
    return (
      <div className="grid grid-cols-1 gap-y-4 py-6 md:grid-cols-12 md:gap-x-8 md:py-7">
        <div className={QUESTION_CELL}>
          <p className="text-[15px] leading-[1.45] text-ink">{view.question}</p>
          <p className="mt-1.5 text-[10px] uppercase tracking-[0.09em] text-ink-3">{view.typeLabel}</p>
        </div>
        <div className="md:col-span-7">
          <div className="flex items-center gap-3 pb-1.5 text-[9.5px] uppercase tracking-[0.09em] text-ink-3">
            <p className="min-w-0 flex-1">Clause</p>
            <p className="w-11 text-right">Answer</p>
            <p className="w-11 text-right">Likely</p>
            <p className="w-10 text-right">Conf.</p>
          </div>
          <div className="border-t border-line">
            {view.items.map((item) => (
              <div key={item.key} className="flex items-center gap-3 border-b border-line py-2.5 last:border-b-0">
                <p className="min-w-0 flex-1 truncate text-[12.5px] text-ink-2">{item.label}</p>
                <p className="w-11 text-right text-[12.5px] text-ink">{item.noul >= 0.5 ? "Yes" : "No"}</p>
                <p className="tnum w-11 text-right text-[11.5px] text-ink-3">
                  {Math.round(Math.max(item.noul, 1 - item.noul) * 100)}%
                </p>
                <p
                  className={cn(
                    "tnum w-10 text-right text-[11.5px]",
                    item.confidence < CONFIDENCE_FLOOR ? "text-accent" : "text-ink-3"
                  )}
                >
                  {item.confidence.toFixed(2)}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-y-4 py-6 md:grid-cols-12 md:gap-x-8 md:py-7">
      <div className={QUESTION_CELL}>
        <p className="text-[15px] leading-[1.45] text-ink">{view.question}</p>
        <p className="mt-1.5 text-[10px] uppercase tracking-[0.09em] text-ink-3">{view.typeLabel}</p>
      </div>

      <div className={ANSWER_CELL}>
        {view.kind === "noul" && (
          <div>
            <p className="text-[19px] leading-none tracking-[-0.01em] text-ink">
              {view.noul >= 0.5 ? "Yes" : "No"}
            </p>
            <p className="tnum mt-2 text-[11.5px] text-ink-3">
              {Math.round(Math.max(view.noul, 1 - view.noul) * 100)}% likely
            </p>
          </div>
        )}

        {view.kind === "choice" && (
          <div>
            <p className="text-[17px] leading-[1.3] tracking-[-0.01em] text-ink">
              {view.options.find((option) => option.key === view.winner)?.label ?? view.winner}
            </p>
            <StackedStrip segments={view.options} winner={view.winner} />
            <button
              type="button"
              onClick={onToggle}
              className="mt-2.5 text-[11px] text-ink-3 transition-colors hover:text-ink"
            >
              {expanded ? `Hide the ${view.options.length} options` : `All ${view.options.length} options`}
            </button>
            {expanded && (
              <div className="mt-3 space-y-1.5">
                {view.options.map((option) => (
                  <div key={option.key} className="flex items-center gap-2">
                    <p
                      className={cn(
                        "line-clamp-2 min-w-0 flex-1 text-[11.5px] leading-[1.45]",
                        option.key === view.winner ? "text-ink" : "text-ink-2"
                      )}
                    >
                      {option.label}
                    </p>
                    <div className="h-[2px] w-14 shrink-0 bg-line md:w-24">
                      <div
                        className={cn(
                          "h-full",
                          option.key === view.winner ? "bg-ink" : "bg-ink-3/45"
                        )}
                        style={{ width: `${option.probability * 100}%` }}
                      />
                    </div>
                    <p className="tnum w-7 shrink-0 text-right text-[11px] text-ink-3">
                      {Math.round(option.probability * 100)}%
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {view.kind === "score" && (
          <div>
            <p className="line-clamp-2 text-[17px] leading-[1.3] tracking-[-0.01em] text-ink">
              {view.levels.find((level) => level.index === view.winnerIndex)?.label ?? "Level " + view.winnerIndex}
            </p>
            <p className="tnum mt-2 text-[11.5px] text-ink-3">
              level {view.winnerIndex} of {view.levels.length} · expected {view.score.toFixed(2)}
            </p>
            <div className="mt-3 space-y-1.5">
              {view.levels.map((level) => (
                <div key={level.index} className="flex items-center gap-2">
                  <span className="tnum w-2.5 text-[10px] text-ink-3">{level.index}</span>
                  <p
                    title={level.label}
                    className={cn(
                      "min-w-0 flex-1 truncate text-[11px]",
                      level.index === view.winnerIndex ? "text-ink" : "text-ink-3"
                    )}
                  >
                    {shortLevel(level.label)}
                  </p>
                  <div className="h-[2px] w-14 shrink-0 bg-line md:w-24">
                    <div
                      className={cn(
                        "h-full",
                        level.index === view.winnerIndex ? "bg-ink" : "bg-ink-3/45"
                      )}
                      style={{ width: `${level.probability * 100}%` }}
                    />
                  </div>
                  <p className="tnum w-7 shrink-0 text-right text-[11px] text-ink-3">
                    {Math.round(level.probability * 100)}%
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className={CONFIDENCE_CELL}>
        <Confidence value={view.confidence} />
      </div>
    </div>
  );
}
