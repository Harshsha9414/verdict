import { slug } from "./compile";
import type { Answer, RunSnapshot } from "./types";

/** One floor for every question type, in one place, so it can be tuned later. */
export const CONFIDENCE_FLOOR = 0.7;

export interface NoulView {
  kind: "noul";
  id: string;
  question: string;
  typeLabel: string;
  noul: number;
  confidence: number;
}

export interface ChoiceView {
  kind: "choice";
  id: string;
  question: string;
  typeLabel: string;
  winner: string;
  confidence: number;
  options: { key: string; label: string; probability: number }[];
}

export interface ScoreView {
  kind: "score";
  id: string;
  question: string;
  typeLabel: string;
  winnerIndex: number;
  score: number;
  confidence: number;
  levels: { index: number; label: string; probability: number }[];
}

export interface GroupView {
  kind: "group";
  id: string;
  question: string;
  typeLabel: string;
  items: { key: string; label: string; noul: number; confidence: number }[];
}

export type VerdictView = NoulView | ChoiceView | ScoreView | GroupView;

function optionKey(label: string, explicit: string | undefined, index: number) {
  return explicit ?? slug(label, `option_${index + 1}`);
}

export function buildViews(run: RunSnapshot): VerdictView[] {
  return run.rows.map((row) => {
    const compiled = run.compiled.filter((question) => question.rowId === row.id);

    if (row.type === "choice" && row.mode === "tick_all") {
      const items = compiled.map((question) => {
        const option = row.options.find((item) => item.id === question.optionId);
        const answer = run.answers[question.key] as Extract<Answer, { type: "noul" }> | undefined;
        return {
          key: question.key,
          label: option?.label ?? question.key,
          noul: answer?.noul ?? 0,
          confidence: answer?.confidence ?? 0,
        };
      });
      return {
        kind: "group" as const,
        id: row.id,
        question: row.instruction,
        typeLabel: `Tick all that apply · ${items.length} questions`,
        items,
      };
    }

    const question = compiled[0];
    const answer = question ? run.answers[question.key] : undefined;

    if (row.type === "choice" && answer && answer.type === "choice") {
      const options = row.options.map((option, index) => {
        const key = optionKey(option.label, option.key, index);
        return { key, label: option.label, probability: answer.probabilities[key] ?? 0 };
      });
      return {
        kind: "choice" as const,
        id: row.id,
        question: row.instruction,
        typeLabel: `Single choice · ${options.length} options`,
        winner: answer.choice,
        confidence: answer.confidence,
        options,
      };
    }

    if (row.type === "score" && answer && answer.type === "score") {
      const indexes = Object.keys(answer.legend ?? {}).sort((a, b) => Number(a) - Number(b));
      const levels = indexes.map((index) => ({
        index: Number(index),
        label: answer.legend[index] ?? `Level ${index}`,
        probability: answer.probabilities[index] ?? 0,
      }));
      const winner = levels.reduce(
        (best, level) => (level.probability > best.probability ? level : best),
        levels[0] ?? { index: 0, probability: 0 }
      );
      return {
        kind: "score" as const,
        id: row.id,
        question: row.instruction,
        typeLabel: `Rubric score · ${levels.length} levels`,
        winnerIndex: winner.index,
        score: answer.score,
        confidence: answer.confidence,
        levels,
      };
    }

    return {
      kind: "noul" as const,
      id: row.id,
      question: row.instruction,
      typeLabel: "Yes / no",
      noul: answer && answer.type === "noul" ? answer.noul : 0,
      confidence: answer ? answer.confidence : 0,
    };
  });
}

export function summarise(views: VerdictView[]) {
  const total = views.reduce((sum, view) => sum + (view.kind === "group" ? view.items.length : 1), 0);
  const below = views.reduce((sum, view) => {
    if (view.kind === "group") {
      return sum + view.items.filter((item) => item.confidence < CONFIDENCE_FLOOR).length;
    }
    return sum + (view.confidence < CONFIDENCE_FLOOR ? 1 : 0);
  }, 0);
  return { total, below };
}
