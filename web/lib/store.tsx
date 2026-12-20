"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { compileRows } from "./compile";
import { checkFile } from "./files";
import { presetById } from "./presets";
import { estimateFileTokens, estimateQuestionTokens, measureFile } from "./tokens";
import type {
  ChoiceMode,
  CompiledQuestion,
  FileMeta,
  QuestionType,
  Resolution,
  RowDraft,
  RunSnapshot,
} from "./types";

const STORAGE_KEY = "verdict.state.v2";

/**
 * The bytes live here, outside React state, for the length of the tab. Nothing
 * is written to disk: the file leaves the machine on submit and no later.
 */
let fileBytes: File | null = null;

const newId = () => Math.random().toString(36).slice(2, 10);

export function makeRow(type: QuestionType, patch: Partial<RowDraft> = {}): RowDraft {
  const base: RowDraft = {
    id: newId(),
    type,
    instruction: "",
    options:
      type === "choice"
        ? [
            { id: newId(), label: "" },
            { id: newId(), label: "" },
          ]
        : [],
    mode: "pick_one",
    levels: type === "score" ? ["", ""] : [],
  };
  return { ...base, ...patch };
}

interface ApiError {
  code: string;
  message: string;
}

interface VerdictContextValue {
  file: FileMeta | null;
  fileError: ApiError | null;
  resolution: Resolution;
  rows: RowDraft[];
  status: "idle" | "running" | "done" | "error";
  run: RunSnapshot | null;
  error: ApiError | null;
  presetId: string | null;
  /** True once the user edits, adds or removes rows since a preset was loaded. */
  dirty: boolean;
  setFile: (file: File) => void;
  clearFile: () => void;
  setResolution: (resolution: Resolution) => void;
  addRow: (type: QuestionType) => void;
  updateRow: (rowId: string, patch: Partial<RowDraft>) => void;
  removeRow: (rowId: string) => void;
  loadPreset: (presetId: string) => void;
  resetRows: () => void;
  submit: () => Promise<void>;
  clearRun: () => void;
}

const VerdictContext = createContext<VerdictContextValue | null>(null);

export function toRequestQuestions(compiled: CompiledQuestion[]) {
  const questions: Record<string, unknown> = {};
  for (const question of compiled) {
    const payload: Record<string, unknown> = {
      type: question.type,
      instructions: question.instructions,
    };
    if (question.criteria) payload.criteria = question.criteria;
    questions[question.key] = payload;
  }
  return questions;
}

export function VerdictProvider({ children }: { children: React.ReactNode }) {
  const [file, setFileMeta] = useState<FileMeta | null>(null);
  const [fileError, setFileError] = useState<ApiError | null>(null);
  const [resolution, setResolution] = useState<Resolution>("medium");
  const [rows, setRows] = useState<RowDraft[]>([]);
  const [presetId, setPresetId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<VerdictContextValue["status"]>("idle");
  const [run, setRun] = useState<RunSnapshot | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const hydrated = useRef(false);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as {
          file?: FileMeta | null;
          resolution?: Resolution;
          rows?: RowDraft[];
          presetId?: string | null;
          dirty?: boolean;
          run?: RunSnapshot | null;
        };
        if (saved.file) setFileMeta(saved.file);
        if (saved.resolution) setResolution(saved.resolution);
        if (saved.rows) setRows(saved.rows);
        if (saved.presetId) setPresetId(saved.presetId);
        if (typeof saved.dirty === "boolean") setDirty(saved.dirty);
        if (saved.run) {
          setRun(saved.run);
          setStatus("done");
        }
      }
    } catch {
      // A cold tab is a fine starting point.
    }
    hydrated.current = true;
  }, []);

  useEffect(() => {
    if (!hydrated.current) return;
    try {
      window.sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ file, resolution, rows, presetId, dirty, run })
      );
    } catch {
      // Quota is not worth failing a run over.
    }
  }, [file, resolution, rows, presetId, dirty, run]);

  const setFile = useCallback(
    (picked: File) => {
      const check = checkFile({ name: picked.name, size: picked.size, type: picked.type });
      // Uploading a different document starts a fresh checklist. Without this,
      // preset or sample rows from the previous document stayed in state and
      // appeared prefilled on the Questions screen.
      const hadFile = file !== null;
      const clearQuestions = () => {
        setRows([]);
        setPresetId(null);
        setDirty(false);
      };

      if (!check.ok) {
        fileBytes = null;
        setFileMeta(null);
        if (hadFile) clearQuestions();
        setFileError({ code: check.code, message: check.message });
        return;
      }

      if (hadFile) clearQuestions();
      fileBytes = picked;
      setFileError(null);
      setFileMeta(check.meta);
      setRun(null);
      setStatus("idle");
      // Page count and duration are what the token estimate needs; file size alone
      // under-counts a text PDF by more than an order of magnitude.
      void measureFile(picked, check.meta).then((measured) => {
        if (fileBytes !== picked) return;
        setFileMeta((current) => (current ? { ...current, ...measured } : current));
      });
    },
    [file]
  );

  const clearFile = useCallback(() => {
    fileBytes = null;
    setFileMeta(null);
    setFileError(null);
    setRows([]);
    setPresetId(null);
    setDirty(false);
    setRun(null);
    setStatus("idle");
  }, []);

  const addRow = useCallback((type: QuestionType) => {
    setRows((current) => [...current, makeRow(type)]);
    setDirty(true);
  }, []);

  const updateRow = useCallback((rowId: string, patch: Partial<RowDraft>) => {
    setRows((current) =>
      current.map((row) => (row.id === rowId ? { ...row, ...patch } : row))
    );
    setDirty(true);
  }, []);

  const removeRow = useCallback((rowId: string) => {
    setRows((current) => current.filter((row) => row.id !== rowId));
    setDirty(true);
  }, []);

  const loadPreset = useCallback((id: string) => {
    const preset = presetById(id);
    if (!preset) return;
    setRows(preset.rows.map((row) => ({ ...row, id: newId() })));
    setPresetId(id);
    setDirty(false);
    setRun(null);
    setStatus("idle");
  }, []);

  const resetRows = useCallback(() => {
    setRows([]);
    setPresetId(null);
    setDirty(false);
    setRun(null);
    setStatus("idle");
  }, []);

  const clearRun = useCallback(() => {
    setRun(null);
    setStatus("idle");
    setError(null);
  }, []);

  const submit = useCallback(async () => {
    if (!file) return;
    if (!fileBytes) {
      setError({
        code: "file_missing",
        message:
          "The file is no longer in memory after a reload. Choose it again on the upload screen, then run the checklist.",
      });
      setStatus("error");
      return;
    }
    const compiled = compileRows(rows);
    const body = new FormData();
    // The multipart part's Content-Type carries the resolved MIME type, even
    // when the browser reported nothing (Safari .heic) or an unsupported type.
    const payload =
      fileBytes.type === file.mimeType
        ? fileBytes
        : new File([fileBytes], file.name, { type: file.mimeType });
    body.append("file", payload, file.name);
    body.append("questions", JSON.stringify(toRequestQuestions(compiled)));
    // Audio blocks have no resolution setting; the proxy rejects an explicit one.
    if (file.block !== "audio") body.append("resolution", resolution);
    const estimated =
      estimateFileTokens(file, resolution).tokens + estimateQuestionTokens(compiled);

    setError(null);
    setStatus("running");

    // 130 seconds on the client, just past the proxy's 120 second upstream
    // deadline, so a hung request ends in a message instead of a spinner.
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 130_000);

    try {
      const response = await fetch("/api/decide", {
        method: "POST",
        body,
        signal: controller.signal,
      });
      const raw = await response.text();
      let data: {
        answers?: RunSnapshot["answers"];
        usage?: RunSnapshot["usage"];
        elapsed_ms?: number;
        error?: ApiError;
      } | null = null;
      try {
        data = raw ? JSON.parse(raw) : null;
      } catch {
        data = null;
      }
      if (!response.ok) {
        setError(
          data?.error ?? {
            code: "upstream_error",
            message: `The run did not complete (HTTP ${response.status}). Nothing was stored.`,
          }
        );
        setStatus("error");
        return;
      }
      if (!data?.answers) {
        setError({ code: "upstream_error", message: "The proxy returned no answers. Nothing was stored." });
        setStatus("error");
        return;
      }
      const realTokens = data.usage?.total_input_tokens ?? 0;
      if (estimated > 0 && realTokens > 0) {
        // Reconcile the estimate with real usage; log the ratio number only.
        console.info(Number((realTokens / estimated).toFixed(2)));
      }
      setRun({
        file,
        rows,
        compiled,
        answers: data.answers,
        usage: data.usage as RunSnapshot["usage"],
        elapsed_ms: data.elapsed_ms ?? 0,
        resolution,
        finishedAt: Date.now(),
      });
      setStatus("done");
    } catch (cause) {
      const aborted = cause instanceof Error && cause.name === "AbortError";
      setError({
        code: aborted ? "client_timeout" : "upstream_error",
        message: aborted
          ? "The call ran past 130 seconds and was stopped here. A large video or PDF is the usual cause. Nothing was stored."
          : "The request did not complete. Nothing was stored.",
      });
      setStatus("error");
    } finally {
      clearTimeout(timeout);
    }
  }, [file, rows, resolution]);

  const value = useMemo<VerdictContextValue>(
    () => ({
      file,
      fileError,
      resolution,
      rows,
      status,
      run,
      error,
      presetId,
      dirty,
      setFile,
      clearFile,
      setResolution,
      addRow,
      updateRow,
      removeRow,
      loadPreset,
      resetRows,
      submit,
      clearRun,
    }),
    [
      file,
      fileError,
      resolution,
      rows,
      status,
      run,
      error,
      presetId,
      dirty,
      setFile,
      clearFile,
      addRow,
      updateRow,
      removeRow,
      loadPreset,
      resetRows,
      submit,
      clearRun,
    ]
  );

  return <VerdictContext.Provider value={value}>{children}</VerdictContext.Provider>;
}

export function useVerdict() {
  const context = useContext(VerdictContext);
  if (!context) throw new Error("useVerdict must be used inside VerdictProvider");
  return context;
}

export type { ChoiceMode };
