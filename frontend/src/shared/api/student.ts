import { request } from "./client";
import type { StudyPair } from "./studyAI";

export type StudentSource = {
  title: string;
  part: string;
  date: string;
  kind: "canvas" | "mock" | "practice" | "retest";
  score?: number;
  total?: number;
  response?: string;
  prompt?: string;
  feedback?: string;
  partial?: boolean;
  task?: string;
  helped?: boolean;
  correct?: boolean;
  unsure?: boolean;
  mode?: string;
  attempt?: number;
};
export type Sources = Record<number, StudentSource>;
type Finding = {
  skill: StudyPair;
  observation: StudyPair;
  next_step: StudyPair;
  concept: number;
  refs: number[];
};
type StudentSkill = Finding & {
  status: "meets" | "developing" | "mixed" | "unknown";
  target: number;
  shown: number;
  expectation: StudyPair;
};
type Correction = Finding & { status?: never; part: string; paragraph: number };
export type StudentFinding = StudentSkill | Correction;
export type StudentData = {
  items: {
    key: string;
    title: string;
    score?: number;
    total?: number;
    date?: string;
    revision: number;
  }[];
  teacher: "missing" | "current" | "review";
  concepts: number;
  enabled: boolean;
  review: {
    origin: "codex_cli" | "notes";
    ticket: string;
    created_at: string;
    changed: boolean;
    skills: StudentSkill[];
    corrections?: Correction[];
    items: string[];
  } | null;
};
export type Preview = {
  digest: string;
  packet: {
    records: Sources;
    concepts: Record<number, string>;
    links: unknown[];
    standards: unknown[];
  };
};
const url = (id: number) => "/courses/" + id + "/student-model";
const post = (body: unknown) => ({
  method: "POST",
  body: JSON.stringify(body),
});
export const student = {
  overview: (id: number, signal: AbortSignal) =>
    request<StudentData>(url(id), { signal }),
  preview: (id: number, items: string[]) =>
    request<Preview>(url(id) + "/preview", post({ items })),
  sources: (id: number, ticket: string, signal: AbortSignal) =>
    request<Sources>(url(id) + "/" + ticket + "/sources", { signal }),
  analyze: (id: number, items: string[], digest: string) =>
    request<StudentData>(
      url(id),
      post({
        items,
        digest,
        permitted: true,
        provider: "codex_cli",
        ticket: crypto.randomUUID(),
      }),
    ),
};
