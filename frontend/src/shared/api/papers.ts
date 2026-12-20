import { request } from "./client";
import type { MaterialRole } from "./professor";

export type Pair = { en: string; zh: string };
export type Source = { id: number; title: string; role: MaterialRole };
export type Page<T> = { items: T[]; more: boolean };
export type Gap = {
  id: number;
  run_id: number;
  part: string;
  title: Pair;
  score: number;
  total: number;
  resolved_by: number | null;
};
export type Summary = {
  id: number;
  created: string;
  state: "ready" | "running" | "paused" | "submitted" | "graded";
  example: boolean;
  gap_id: number | null;
  minutes: number;
  total: number;
  score: number | null;
  count: number;
};
export type Desk = {
  sources: Source[];
  unavailable: number;
  profile: "missing" | "review" | "current";
  points: number | null;
  policy: string;
  history: Page<Summary>;
  mistakes: Page<Gap>;
};
export type Form = {
  materials: Record<number, MaterialRole>;
  minutes: number | null;
  count: number | null;
  points: number | null;
  gap_id: number | null;
  use_profile: boolean;
};
export type Draft = {
  answers: Record<string, string>;
  flags: number[];
  position: number;
};
export type EditAction = "start" | "save" | "pause" | "resume" | "submit";
export type Part = {
  kind: "write" | "number" | "choice";
  max: number;
  ask: Pair;
  guide?: Pair;
  criteria?: { points: number; label: Pair }[];
  key?: string;
};
export type Question = {
  title: Pair;
  case: Pair;
  choices: Pair[];
  parts: Part[];
  refs?: number[];
  concept_id?: number;
  extension?: Pair;
};
export type Mark = { scores: number[]; comment: Pair };
type Ref = {
  material: number;
  id: number | null;
  title: string;
  quote: string;
  locator_kind: string;
  locator_index: number;
  kind: string;
};
export type Paper = Summary & {
  version: number;
  remaining_ms: number;
  draft: Partial<Draft>;
  aids: Pair;
  format_note: Pair;
  questions: Question[];
  roles: Form["materials"];
  profile: boolean;
  graph_size: number;
  edge_count: number;
  report: Record<string, Mark> | null;
  sources: Record<number, Ref>;
  rule_refs: number[];
};
const permission = () => ({
  ticket: crypto.randomUUID(),
  permitted: true,
  provider: "codex_cli",
});
export function papers(course: number, exam: number) {
  const url = "/courses/" + course + "/assessments/" + exam + "/papers";
  return {
    desk: () => request<Desk>(url),
    history: (after: number) =>
      request<Page<Summary>>(url + "/history?after=" + after),
    mistakes: (resolved: boolean, after?: number) =>
      request<Page<Gap>>(
        url +
          "/mistakes?resolved=" +
          resolved +
          (after ? "&after=" + after : ""),
      ),
    get: (id: number) => request<Paper>(url + "/" + id),
    generate: (form: Form) =>
      request<Paper>(url, {
        method: "POST",
        body: JSON.stringify({ ...form, ...permission() }),
      }),
    edit: (p: Paper, action: EditAction, draft?: Draft, keepalive = false) =>
      request<Paper>(url + "/" + p.id, {
        method: "PUT",
        keepalive,
        body: JSON.stringify({ ...draft, version: p.version, action }),
      }),
    grade: (id: number, ai: boolean) =>
      request<Paper>(url + "/" + id + "/grade", {
        method: "POST",
        body: ai ? JSON.stringify(permission()) : undefined,
      }),
  };
}
export type Papers = ReturnType<typeof papers>;
