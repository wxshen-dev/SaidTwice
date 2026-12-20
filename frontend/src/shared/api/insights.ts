import { request } from "./client";
import type { StudyPair } from "./studyAI";

export type Facet =
  "priority" | "depth" | "reasoning" | "assessment" | "grading";
export type Scope = "class" | "course" | "assignment" | "exam" | "historical";
export type Review = { decision: "open" | "useful" | "disputed"; note: string };
export type Insight = {
  id: number;
  concept_id: number;
  concept: string;
  facet: Facet;
  scope: Scope;
  title: StudyPair;
  decision: Review["decision"];
  changed: boolean;
  updated_at: string;
};
export type Citation = {
  teaching_roles?: (
    | "explanation"
    | "question"
    | "feedback"
    | "emphasis"
    | "assessment"
    | "qualification"
    | "unresolved"
  )[];
  id: number | null;
  material: number;
  title: string;
  quote: string;
  current: boolean;
  locator_kind: string;
  locator_index: number;
  kind:
    | "class"
    | "reading"
    | "assignment"
    | "rubric"
    | "syllabus"
    | "assessment"
    | "sample"
    | "other";
};
export type Analysis = {
  title: StudyPair;
  expectation: StudyPair;
  check: StudyPair;
  limit: StudyPair;
};
export type InsightDetail = Analysis &
  Review & { citations: Citation[]; previous: Analysis | null };

const base = (course: number) => `/courses/${course}/insights`;
export const insights = {
  list: (
    course: number,
    facet: string,
    search: string,
    offset: number,
    signal: AbortSignal,
  ) => {
    const params = new URLSearchParams({
      facet,
      search,
      offset: String(offset),
    });
    return request<{ items: Insight[]; more: boolean }>(
      `${base(course)}?${params}`,
      { signal },
    );
  },
  read: (course: number, id: number, signal: AbortSignal) =>
    request<InsightDetail>(`${base(course)}/${id}`, { signal }),
  save: (course: number, id: number, review: Review) =>
    request<Review>(`${base(course)}/${id}/review`, {
      method: "PUT",
      body: JSON.stringify(review),
    }),
};
