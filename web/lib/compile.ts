import type { CompiledQuestion, RowDraft } from "./types";

export function slug(text: string, fallback: string) {
  const cleaned = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return cleaned || fallback;
}

function take(base: string, used: Set<string>) {
  let key = base.slice(0, 64);
  let n = 2;
  while (used.has(key)) {
    const suffix = `_${n++}`;
    key = base.slice(0, 64 - suffix.length) + suffix;
  }
  used.add(key);
  return key;
}

/**
 * Turns builder rows into the questions map the API takes.
 *
 * A tick-all row is not a question type in the API: it compiles to one yes/no
 * question per option, keyed group__option, because a choice question returns
 * exactly one winner and would silently drop the rest.
 */
export function compileRows(rows: RowDraft[]): CompiledQuestion[] {
  const used = new Set<string>();
  const out: CompiledQuestion[] = [];

  rows.forEach((row, index) => {
    const base = row.key ? row.key : slug(row.instruction, `q${index + 1}`);

    if (row.type === "choice" && row.mode === "tick_all") {
      const optionKeys = new Set<string>();
      row.options.forEach((option, optionIndex) => {
        const optionKey = take(
          option.key ? option.key : slug(option.label, `option_${optionIndex + 1}`),
          optionKeys
        );
        out.push({
          key: take(`${base.slice(0, 61)}__${optionKey}`, used),
          rowId: row.id,
          optionId: option.id,
          type: "noul",
          instructions: `Does this document contain: ${option.label}?`,
          criteria: null,
        });
      });
      return;
    }

    if (row.type === "choice") {
      const criteria: Record<string, string> = {};
      const optionKeys = new Set<string>();
      row.options.forEach((option, optionIndex) => {
        const optionKey = take(
          option.key ? option.key : slug(option.label, `option_${optionIndex + 1}`),
          optionKeys
        );
        // The label is the only text the user wrote for this option, so it is
        // the description the model gets. Sending "" leaves the model reading
        // nothing but the key.
        criteria[optionKey] = option.label.trim();
      });
      out.push({
        key: take(base, used),
        rowId: row.id,
        type: "choice",
        instructions: row.instruction,
        criteria,
      });
      return;
    }

    if (row.type === "score") {
      out.push({
        key: take(base, used),
        rowId: row.id,
        type: "score",
        instructions: row.instruction,
        criteria: row.levels,
      });
      return;
    }

    out.push({
      key: take(base, used),
      rowId: row.id,
      type: "noul",
      instructions: row.instruction,
      criteria: null,
    });
  });

  return out;
}

export interface RowIssue {
  rowId: string;
  message: string;
}

export const MAX_QUESTIONS = 1000;
export const MAX_LEVELS = 10;
export const MIN_LEVELS = 2;
export const MIN_OPTIONS = 2;

export function validateRows(rows: RowDraft[]): RowIssue[] {
  const issues: RowIssue[] = [];
  rows.forEach((row, index) => {
    const where = `Question ${index + 1}`;
    if (!row.instruction.trim()) {
      issues.push({ rowId: row.id, message: `${where} needs an instruction.` });
    }
    if (row.type === "choice") {
      const filled = row.options.filter((option) => option.label.trim());
      if (filled.length < MIN_OPTIONS) {
        issues.push({ rowId: row.id, message: `${where} needs at least two options.` });
      } else if (filled.length !== row.options.length) {
        issues.push({ rowId: row.id, message: `${where} has an empty option.` });
      }
    }
    if (row.type === "score") {
      const filled = row.levels.filter((level) => level.trim());
      if (filled.length < MIN_LEVELS) {
        issues.push({ rowId: row.id, message: `${where} needs at least two levels.` });
      }
      if (filled.length > MAX_LEVELS) {
        issues.push({ rowId: row.id, message: `${where} is capped at ten levels.` });
      } else if (filled.length >= MIN_LEVELS && filled.length !== row.levels.length) {
        issues.push({ rowId: row.id, message: `${where} has an empty level.` });
      }
    }
  });
  return issues;
}

export function countQuestions(rows: RowDraft[]) {
  return compileRows(rows).length;
}
