import { request } from "./client";
import type { Citation, Facet } from "./insights";
import type { InputSource, StudyPair } from "./studyAI";

export type MaterialRole = Exclude<Citation["kind"], "rubric">;
export type LearningAction = {
  context?: StudyPair;
  scope_quote?: string;
  demonstrate: StudyPair;
  boundary: StudyPair;
  basis:
    | "stated"
    | "classroom"
    | "historical"
    | "inferred"
    | "practice"
    | "uncertain";
  refs: number[];
};
// Stored reports before action-level evidence have a single observation per skill.
type Standard = { skill: StudyPair } & (
  { actions: LearningAction[] } | LearningAction
);
export type SourceUse = {
  role: "supports" | "qualifies" | "background" | "unresolved";
  reason: StudyPair;
  refs: number[];
};
type Profile = Record<Facet, { summary: StudyPair; refs: number[] }> & {
  standards: Standard[];
  source_use?: SourceUse[];
};
export type CourseReport = {
  ticket: string;
  created_at: string;
  profile: Profile;
  coverage: Partial<Record<MaterialRole, number>>;
  reused?: number;
  unresolved?: number[];
  stale: boolean;
  review?: Partial<Record<Facet, StudyPair>>;
};
const base = (course: number) => `/courses/${course}/professor-model`;
export const professor = {
  latest: (course: number, signal: AbortSignal) =>
    request<CourseReport | null>(base(course), { signal }),
  sources: (course: number, ticket: string, signal: AbortSignal) =>
    request<Record<number, Citation>>(`${base(course)}/${ticket}/sources`, {
      signal,
    }),
  materials: (course: number, offset: number, signal: AbortSignal) =>
    request<{
      items: (InputSource & { has_teaching: boolean })[];
      more: boolean;
    }>(`${base(course)}/materials?offset=${offset}`, { signal }),
  analyze: (course: number, materials: Record<number, MaterialRole>) =>
    request<CourseReport>(base(course), {
      method: "POST",
      body: JSON.stringify({
        provider: "codex_cli",
        permitted: true,
        ticket: crypto.randomUUID(),
        materials,
      }),
    }),
};
