"use client";

import { useEffect, useRef } from "react";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { MAX_LEVELS } from "@/lib/compile";
import { useVerdict } from "@/lib/store";
import type { ChoiceMode, OptionDraft, QuestionType, RowDraft } from "@/lib/types";
import { cn } from "@/lib/utils";

const TYPE_LABEL: Record<QuestionType, string> = {
  noul: "Yes / No",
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
        "block w-full resize-none overflow-hidden border-0 bg-transparent px-0 outline-none placeholder:text-mute",
        className
      )}
    />
  );
}

export function QuestionRow({
  row,
  index,
  sentKey,
}: {
  row: RowDraft;
  index: number;
  sentKey: string;
}) {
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
    <div className="card mb-3.5 p-5 transition-colors hover:border-line-2 md:px-7 md:py-[26px]">
      <div className="mb-3 flex flex-wrap items-center gap-x-3.5 gap-y-2">
        <span className="w-7 shrink-0 font-serif text-[22px] italic leading-none text-accent">
          {String(index + 1).padStart(2, "0")}
        </span>

        <Select value={row.type} onValueChange={(value) => changeType(value as QuestionType)}>
          <SelectTrigger aria-label={`Question ${index + 1} type`}>
            <SelectValue />
            {row.type === "choice" && row.mode === "tick_all" && (
              <span className="text-mute">· tick all</span>
            )}
          </SelectTrigger>
          <SelectContent>
            {(["noul", "choice", "score"] as QuestionType[]).map((type) => (
              <SelectItem key={type} value={type}>
                {TYPE_LABEL[type]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="ml-auto flex min-w-0 items-center gap-3">
          <span
            className="hidden min-w-0 break-all text-right font-mono text-[11px] leading-[1.4] text-mute sm:block"
            title={`Key sent: ${sentKey}`}
          >
            {sentKey}
          </span>
          <button
            type="button"
            onClick={() => removeRow(row.id)}
            className="shrink-0 text-[12px] text-mute transition-colors hover:text-accent"
          >
            Remove
          </button>
        </div>
      </div>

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
        className="border-b border-transparent py-1 font-serif text-[19px] font-normal leading-[1.4] text-ink transition-colors hover:border-line focus:border-accent focus-visible:outline-none"
      />

      {row.type === "choice" && (
        <>
          <div className="mt-3.5 grid gap-1.5">
            {row.options.map((option, optionIndex) => (
              <div
                key={option.id}
                className="group flex items-center gap-3 rounded-[8px] bg-paper px-3 py-2"
              >
                <span className="w-4 shrink-0 font-mono text-[11px] text-mute">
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
                  ariaLabel={`Option ${String.fromCharCode(65 + optionIndex)} for question ${index + 1}`}
                  placeholder={optionIndex === 0 ? "First option" : "Another option"}
                  className="min-w-0 flex-1 border-b border-transparent py-0.5 text-[14px] leading-[1.4] text-ink-2 transition-colors hover:border-line-2 focus:border-accent focus-visible:outline-none"
                />
                <button
                  type="button"
                  aria-label={`Remove option ${optionIndex + 1}`}
                  onClick={() =>
                    updateRow(row.id, {
                      options: row.options.filter((item) => item.id !== option.id),
                    })
                  }
                  className="shrink-0 px-1 text-[14px] leading-none text-mute opacity-100 transition hover:text-ink focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 sm:focus-visible:opacity-100"
                >
                  ×
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => updateRow(row.id, { options: [...row.options, newOption()] })}
              className="ml-7 mt-2 w-fit text-[12.5px] text-mute transition-colors hover:text-ink"
            >
              + Add option
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-3">
            <ToggleGroup
              type="single"
              aria-label={`Question ${index + 1} answer mode`}
              value={row.mode}
              onValueChange={(value) => value && updateRow(row.id, { mode: value as ChoiceMode })}
            >
              <ToggleGroupItem value="pick_one">Pick one</ToggleGroupItem>
              <ToggleGroupItem value="tick_all">Tick all that apply</ToggleGroupItem>
            </ToggleGroup>
            <p className="text-[11px] leading-[1.5] text-mute">
              {row.mode === "pick_one"
                ? "Single-select. One option comes back."
                : `Sends ${filledOptions || 0} questions, one per option.`}
            </p>
          </div>
        </>
      )}

      {row.type === "score" && (
        <>
          <div className="mt-3.5 grid gap-1.5">
            {row.levels.map((level, levelIndex) => (
              <div
                key={levelIndex}
                className="group flex items-center gap-3 rounded-[8px] bg-paper px-3 py-2"
              >
                <span className="w-4 shrink-0 font-mono text-[11px] text-mute">{levelIndex}</span>
                <AutoText
                  value={level}
                  onChange={(value) =>
                    updateRow(row.id, {
                      levels: row.levels.map((item, i) => (i === levelIndex ? value : item)),
                    })
                  }
                  ariaLabel={`Level ${levelIndex} for question ${index + 1}`}
                  placeholder={levelIndex === 0 ? "Lowest level" : "Next level up"}
                  className="min-w-0 flex-1 border-b border-transparent py-0.5 text-[14px] leading-[1.4] text-ink-2 transition-colors hover:border-line-2 focus:border-accent focus-visible:outline-none"
                />
                <button
                  type="button"
                  aria-label={`Remove level ${levelIndex}`}
                  onClick={() =>
                    updateRow(row.id, { levels: row.levels.filter((_, i) => i !== levelIndex) })
                  }
                  className="shrink-0 px-1 text-[14px] leading-none text-mute opacity-100 transition hover:text-ink focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 sm:focus-visible:opacity-100"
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
                "ml-7 mt-2 w-fit text-[12.5px] text-mute transition-colors hover:text-ink",
                row.levels.length >= MAX_LEVELS && "pointer-events-none opacity-40"
              )}
            >
              + Add level
            </button>
          </div>
          <p className="mt-2 pl-7 text-[11px] leading-[1.5] text-mute">
            Ordered lowest to highest, indexed from 0. Two to ten levels.
          </p>
        </>
      )}
    </div>
  );
}
