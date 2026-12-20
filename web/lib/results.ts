import { slug } from "./compile";
import type { Answer, RunSnapshot } from "./types";

/** One floor for every question type, in one place, so it can be tuned later. */
export const CONFIDENCE_FLOOR = 0.7;

export interface NoulView {
  kind: "noul";
  id: string;
  question: string;
  typeLabel: string;
  /** Set for each option of a tick-all row so "Yes · Deposit clause" reads on its own. */
  subject?: string;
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

export type VerdictView = NoulView | ChoiceView | ScoreView;

function optionKey(label: string, explicit: string | undefined, index: number) {
  return explicit ?? slug(label, `option_${index + 1}`);
}

export function buildViews(run: RunSnapshot): VerdictView[] {
  const views: VerdictView[] = [];

  run.rows.forEach((row) => {
    const compiled = run.compiled.filter((question) => question.rowId === row.id);

    // A tick-all row compiles to one yes/no question per option. Each option is
    // its own typed answer, so it earns its own result row and confidence.
    if (row.type === "choice" && row.mode === "tick_all") {
      compiled.forEach((question) => {
        const option = row.options.find((item) => item.id === question.optionId);
        const answer = run.answers[question.key] as Extract<Answer, { type: "noul" }> | undefined;
        views.push({
          kind: "noul",
          id: question.key,
          question: row.instruction,
          typeLabel: "Tick all that apply",
          subject: option?.label ?? question.key,
          noul: answer?.noul ?? 0,
          confidence: answer?.confidence ?? 0,
        });
      });
      return;
    }

    const question = compiled[0];
    const answer = question ? run.answers[question.key] : undefined;

    if (row.type === "choice" && answer && answer.type === "choice") {
      const options = row.options.map((option, index) => {
        const key = optionKey(option.label, option.key, index);
        return { key, label: option.label, probability: answer.probabilities[key] ?? 0 };
      });
      views.push({
        kind: "choice",
        id: row.id,
        question: row.instruction,
        typeLabel: `Single choice · ${options.length} options`,
        winner: answer.choice,
        confidence: answer.confidence,
        options,
      });
      return;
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
      views.push({
        kind: "score",
        id: row.id,
        question: row.instruction,
        typeLabel: `Rubric score · ${levels.length} levels`,
        winnerIndex: winner.index,
        score: answer.score,
        confidence: answer.confidence,
        levels,
      });
      return;
    }

    views.push({
      kind: "noul",
      id: row.id,
      question: row.instruction,
      typeLabel: "Yes / no",
      noul: answer && answer.type === "noul" ? answer.noul : 0,
      confidence: answer ? answer.confidence : 0,
    });
  });

  return views;
}

export function summarise(views: VerdictView[]) {
  const total = views.length;
  const below = views.filter((view) => view.confidence < CONFIDENCE_FLOOR).length;
  const average =
    total === 0 ? 0 : views.reduce((sum, view) => sum + view.confidence, 0) / total;
  return { total, below, average };
}
