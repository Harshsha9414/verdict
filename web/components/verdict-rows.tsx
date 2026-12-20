"use client";

import { CONFIDENCE_FLOOR, type VerdictView } from "@/lib/results";
import { cn } from "@/lib/utils";

/** "Moderate: notice over 60 days..." reads as "Moderate" in a tight list. */
function shortLevel(label: string) {
  const [head, ...rest] = label.split(":");
  if (rest.length > 0 && head.length <= 28) return head.trim();
  return label;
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
    <div className="relative h-[4px] w-full overflow-hidden rounded-[4px] bg-line">
      {segments.map((segment) => {
        const left = offset;
        offset += segment.probability * 100;
        return (
          <i
            key={segment.key}
            className={cn(
              "absolute inset-y-0 block",
              segment.key === winner ? "bg-ink" : "bg-ink/20"
            )}
            style={{ left: `${left}%`, width: `${segment.probability * 100}%` }}
          />
        );
      })}
    </div>
  );
}

function answerText(view: VerdictView) {
  if (view.kind === "noul") {
    return `${view.noul >= 0.5 ? "Yes" : "No"}${view.subject ? ` · ${view.subject}` : ""}`;
  }
  if (view.kind === "choice") {
    return view.options.find((option) => option.key === view.winner)?.label ?? view.winner;
  }
  const winner = view.levels.find((level) => level.index === view.winnerIndex);
  return `${view.winnerIndex} of ${view.levels.length} · ${shortLevel(
    winner?.label ?? `Level ${view.winnerIndex}`
  )}`;
}

export function VerdictRow({
  view,
  index,
  expanded,
  onToggle,
}: {
  view: VerdictView;
  index: number;
  expanded: boolean;
  onToggle: () => void;
}) {
  const low = view.confidence < CONFIDENCE_FLOOR;
  const scoreWinner =
    view.kind === "score" ? view.levels.find((level) => level.index === view.winnerIndex) : undefined;

  return (
    <div
      className={cn(
        "res-row grid grid-cols-[30px_minmax(0,1fr)] items-start gap-x-5 border-t border-line px-1 py-6 min-[700px]:grid-cols-[40px_minmax(0,1fr)_220px] min-[700px]:items-center",
        low && "low"
      )}
      style={{ animationDelay: `${index * 70}ms` }}
    >
      <span className="font-serif text-[22px] italic leading-none text-accent">
        {String(index + 1).padStart(2, "0")}
      </span>

      <div className="min-w-0">
        <div className="font-serif text-[21px] font-normal leading-[1.25] tracking-[-0.01em] text-ink">
          {answerText(view)}
          {low && <span className="pill">Review</span>}
        </div>

        {view.kind === "score" && scoreWinner && scoreWinner.label !== shortLevel(scoreWinner.label) && (
          <p className="mt-1 text-[12px] leading-[1.45] text-ink-2">{scoreWinner.label}</p>
        )}

        <p className="mt-1 text-[13px] leading-[1.45] text-mute">{view.question}</p>

        {view.kind === "noul" && (
          <p className="tnum mt-1.5 font-mono text-[11px] text-mute">
            {Math.round(Math.max(view.noul, 1 - view.noul) * 100)}% likely
          </p>
        )}

        {view.kind === "choice" && (
          <>
            <div className="mt-2.5 max-w-[280px]">
              <StackedStrip segments={view.options} winner={view.winner} />
            </div>
            <button
              type="button"
              onClick={onToggle}
              className="mt-2.5 text-[11.5px] text-mute underline decoration-line-2 underline-offset-4 transition-colors hover:text-ink"
            >
              {expanded
                ? `Hide the ${view.options.length} options`
                : `All ${view.options.length} options`}
            </button>
            {expanded && (
              <div className="mt-3 max-w-[420px] space-y-1.5">
                {view.options.map((option) => (
                  <div key={option.key} className="flex items-center gap-2.5">
                    <p
                      className={cn(
                        "line-clamp-2 min-w-0 flex-1 text-[11.5px] leading-[1.45]",
                        option.key === view.winner ? "text-ink" : "text-ink-2"
                      )}
                    >
                      {option.label}
                    </p>
                    <div className="h-[2px] w-16 shrink-0 overflow-hidden rounded bg-line md:w-24">
                      <i
                        className={cn(
                          "block h-full",
                          option.key === view.winner ? "bg-ink" : "bg-mute/60"
                        )}
                        style={{ width: `${option.probability * 100}%` }}
                      />
                    </div>
                    <p className="tnum w-8 shrink-0 text-right font-mono text-[11px] text-mute">
                      {Math.round(option.probability * 100)}%
                    </p>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {view.kind === "score" && (
          <>
            <p className="tnum mt-1.5 font-mono text-[11px] text-mute">
              expected {view.score.toFixed(2)}
            </p>
            <div className="mt-3 max-w-[420px] space-y-1.5">
              {view.levels.map((level) => (
                <div key={level.index} className="flex items-center gap-2.5">
                  <span className="tnum w-2.5 shrink-0 font-mono text-[10px] text-mute">
                    {level.index}
                  </span>
                  <p
                    title={level.label}
                    className={cn(
                      "min-w-0 flex-1 truncate text-[11px] leading-[1.45]",
                      level.index === view.winnerIndex ? "text-ink" : "text-ink-2"
                    )}
                  >
                    {shortLevel(level.label)}
                  </p>
                  <div className="h-[2px] w-16 shrink-0 overflow-hidden rounded bg-line md:w-24">
                    <i
                      className={cn(
                        "block h-full",
                        level.index === view.winnerIndex ? "bg-ink" : "bg-mute/60"
                      )}
                      style={{ width: `${level.probability * 100}%` }}
                    />
                  </div>
                  <p className="tnum w-8 shrink-0 text-right font-mono text-[11px] text-mute">
                    {Math.round(level.probability * 100)}%
                  </p>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="col-start-2 mt-3 min-[700px]:col-start-auto min-[700px]:mt-0 min-[700px]:text-right">
        <div className="flex items-center gap-3 min-[700px]:block">
          <span
            className={cn(
              "tnum whitespace-nowrap font-mono text-[11px]",
              low ? "text-accent" : "text-mute"
            )}
          >
            {Math.round(view.confidence * 100)}% confident
          </span>
          <div className="h-[3px] min-w-0 flex-1 overflow-hidden rounded-[3px] bg-line min-[700px]:mt-2 min-[700px]:w-full min-[700px]:flex-none">
            <i
              className={cn("block h-full rounded-[3px]", low ? "bg-accent" : "bg-ink")}
              style={{ width: `${Math.max(2, view.confidence * 100)}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
