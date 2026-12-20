export type QuestionType = "noul" | "choice" | "score";

export type ChoiceMode = "pick_one" | "tick_all";

export type Resolution = "low" | "medium" | "high" | "ultra_high";

export interface OptionDraft {
  id: string;
  label: string;
  /** Stable key used in the API request. Presets set it; hand-written rows derive it. */
  key?: string;
}

export interface RowDraft {
  id: string;
  type: QuestionType;
  instruction: string;
  /** Stable key used in the API request. Presets set it; hand-written rows derive it. */
  key?: string;
  options: OptionDraft[];
  mode: ChoiceMode;
  levels: string[];
}

export interface CompiledQuestion {
  key: string;
  rowId: string;
  optionId?: string;
  type: QuestionType;
  instructions: string;
  criteria: unknown;
}

export type Answers = Record<string, Answer>;

export type Answer =
  | { type: "noul"; noul: number; confidence: number }
  | { type: "choice"; choice: string; probabilities: Record<string, number>; confidence: number }
  | {
      type: "score";
      score: number;
      legend: Record<string, string>;
      probabilities: Record<string, number>;
      confidence: number;
    };

export interface Usage {
  total_input_tokens: number;
  input_tokens_by_modality: { modality: string; tokens: number }[];
  total_output_tokens: number;
  total_tokens?: number;
}

export interface FileMeta {
  name: string;
  size: number;
  mimeType: string;
  block: "document" | "image" | "audio" | "video";
  /** Measured on selection, never estimated. Drives the token estimate. */
  pages?: number;
  durationSec?: number;
}

export interface RunSnapshot {
  file: FileMeta;
  rows: RowDraft[];
  compiled: CompiledQuestion[];
  answers: Answers;
  usage: Usage;
  elapsed_ms: number;
  resolution: Resolution;
  finishedAt: number;
}
