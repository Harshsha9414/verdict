"use client";

import { useEffect, useRef } from "react";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { MAX_LEVELS } from "@/lib/compile";
import { useVerdict } from "@/lib/store";
import type { ChoiceMode, OptionDraft, QuestionType, RowDraft } from "@/lib/types";
import { cn } from "@/lib/utils";

const TYPE_LABEL: Record<QuestionType, string> = {
  noul: "Yes / no",
  choice: "Single choice",
  score: "Rubric score",
};

const newOption = (): OptionDraft => ({ id: Math.random().toString(36).slice(2, 10), label: "" });

/** A text field that grows with its value, so a long question is never clipped. */
function AutoText({
  value,
  onChange,
  placeholder,
  className,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      rows={1}
      aria-label={ariaLabel}
      value={value}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
      className={cn(
        "block w-full resize-none overflow-hidden border-0 bg-transparent px-0 py-1 outline-none placeholder:text-ink-3/70",
        className
      )}
    />
  );
}

export function QuestionRow({ row, index }: { row: RowDraft; index: number }) {
  const { updateRow, removeRow } = useVerdict();

  const changeType = (type: QuestionType) => {
    if (type === row.type) return;
    if (type === "choice" && row.options.length < 2) {
      updateRow(row.id, { type, options: [newOption(), newOption()] });
      return;
    }
    if (type === "score" && row.levels.length < 2) {
      updateRow(row.id, { type, levels: ["", ""] });
      return;
    }
    updateRow(row.id, { type });
  };

  const filledOptions = row.options.filter((option) => option.label.trim()).length;

  return (
    <div className="rounded-[6px] border border-line bg-panel">
      <div className="flex items-center justify-between gap-3 border-b border-line px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="tnum text-[11px] text-ink-3">{String(index + 1).padStart(2, "0")}</span>
          <Select value={row.type} onValueChange={(value) => changeType(value as QuestionType)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(["noul", "choice", "score"] as QuestionType[]).map((type) => (
                <SelectItem key={type} value={type}>
                  {TYPE_LABEL[type]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-3">
          <span className="tnum text-[11px] text-ink-3">
            {row.type === "choice" && row.mode === "tick_all"
              ? `${filledOptions || 0} questions`
              : "1 question"}
          </span>
          <button
            type="button"
            onClick={() => removeRow(row.id)}
            className="text-[11.5px] text-ink-3 transition-colors hover:text-ink"
          >
            Remove
          </button>
        </div>
      </div>

      <div className="px-3.5 py-3">
        <AutoText
          value={row.instruction}
          onChange={(value) => updateRow(row.id, { instruction: value })}
          ariaLabel={`Question ${index + 1} instruction`}
          placeholder={
            row.type === "score"
              ? "How risky is the termination clause?"
              : row.type === "choice"
                ? "Which option applies here?"
                : "Does the agreement lock the tenant in for a fixed term?"
          }
          className="text-[14.5px] leading-[1.45] text-ink"
        />

        {row.type === "choice" && (
          <>
            <div className="mt-2.5 space-y-0.5">
              {row.options.map((option, optionIndex) => (
                <div key={option.id} className="group flex items-center gap-1.5">
                  <span className="tnum w-3.5 shrink-0 text-[10.5px] text-ink-3">
                    {String.fromCharCode(65 + optionIndex)}
                  </span>
                  <AutoText
                    value={option.label}
                    onChange={(value) =>
                      updateRow(row.id, {
                        options: row.options.map((item) =>
                          item.id === option.id ? { ...item, label: value } : item
                        ),
                      })
                    }
                    placeholder={optionIndex === 0 ? "First option" : "Another option"}
                    className="min-w-0 flex-1 rounded-[4px] border border-transparent px-1.5 text-[13px] leading-[1.5] text-ink transition-colors hover:border-line focus:border-line-strong"
                  />
                  <button
                    type="button"
                    aria-label={`Remove option ${optionIndex + 1}`}
                    onClick={() =>
                      updateRow(row.id, {
                        options: row.options.filter((item) => item.id !== option.id),
                      })
                    }
                    className="shrink-0 px-1 text-[13px] leading-none text-ink-3 opacity-0 transition-opacity hover:text-ink group-hover:opacity-100"
                  >
                    ×
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => updateRow(row.id, { options: [...row.options, newOption()] })}
                className="ml-5 pt-1 text-[11.5px] text-ink-3 transition-colors hover:text-ink"
              >
                + Add option
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-3">
              <ToggleGroup
                type="single"
                value={row.mode}
                onValueChange={(value) => value && updateRow(row.id, { mode: value as ChoiceMode })}
              >
                <ToggleGroupItem value="pick_one">Pick one</ToggleGroupItem>
                <ToggleGroupItem value="tick_all">Tick all that apply</ToggleGroupItem>
              </ToggleGroup>
              <p className="text-[11px] leading-[1.5] text-ink-3">
                {row.mode === "pick_one"
                  ? "Single-select. One option comes back."
                  : `Sends ${filledOptions || 0} questions, one per option.`}
              </p>
            </div>
          </>
        )}

        {row.type === "score" && (
          <>
            <div className="mt-2.5 space-y-0.5">
              {row.levels.map((level, levelIndex) => (
                <div key={levelIndex} className="group flex items-center gap-1.5">
                  <span className="tnum w-3.5 shrink-0 text-[10.5px] text-ink-3">{levelIndex}</span>
                  <AutoText
                    value={level}
                    onChange={(value) =>
                      updateRow(row.id, {
                        levels: row.levels.map((item, i) => (i === levelIndex ? value : item)),
                      })
                    }
                    placeholder={levelIndex === 0 ? "Lowest level" : "Next level up"}
                    className="min-w-0 flex-1 rounded-[4px] border border-transparent px-1.5 text-[13px] leading-[1.5] text-ink transition-colors hover:border-line focus:border-line-strong"
                  />
                  <button
                    type="button"
                    aria-label={`Remove level ${levelIndex}`}
                    onClick={() =>
                      updateRow(row.id, { levels: row.levels.filter((_, i) => i !== levelIndex) })
                    }
                    className="shrink-0 px-1 text-[13px] leading-none text-ink-3 opacity-0 transition-opacity hover:text-ink group-hover:opacity-100"
                  >
                    ×
                  </button>
                </div>
              ))}
              <button
                type="button"
                disabled={row.levels.length >= MAX_LEVELS}
                onClick={() => updateRow(row.id, { levels: [...row.levels, ""] })}
                className={cn(
                  "ml-5 pt-1 text-[11.5px] text-ink-3 transition-colors hover:text-ink",
                  row.levels.length >= MAX_LEVELS && "pointer-events-none opacity-40"
                )}
              >
                + Add level
              </button>
            </div>
            <p className="mt-2 pl-5 text-[11px] leading-[1.5] text-ink-3">
              Ordered lowest to highest, indexed from 0. Two to ten levels.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
