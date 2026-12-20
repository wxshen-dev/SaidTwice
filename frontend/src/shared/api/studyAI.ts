import { request } from "./client";
import type { DiscussionQuestion } from "./types";
export type Provider = "codex_cli" | "claude_cli";
export type InputSource = { id: number; title: string; source_kind: string };
export type Brief = { background: string };
export type SlideNote = { id: number; text: string };
export type Recap = {
  includes_transcript?: boolean;
  token: string;
  material_id?: number;
  selected?: number[];
  sampled: boolean;
  total: number;
  highlights: {
    stars: number;
    title: string;
    title_zh: string;
    takeaway: string;
    takeaway_zh: string;
    reason: string;
    reason_zh: string;
    excerpt: string | null;
    start_ms: number | null;
    segment_id: number | null;
    slide_text?: string | null;
  }[];
};
export type Translations = Record<string, { en?: string; zh?: string }>;
export type StudyPair = { en: string; zh: string };
export type StudyPriority = {
  depth: "exam" | "core" | "brief";
  basis: "assessment" | "teaching" | "foundation" | "background";
  reason: StudyPair;
};
export type StudyPart = {
  title: string;
  title_zh: string;
  meaning: string;
  meaning_zh: string;
  example: string;
  example_zh: string;
};
export type StudyGuide = StudyPriority & {
  class_case?: StudyPair | null;
  scenario: StudyPair | null;
  reasoning: StudyPair | null;
  exercise: {
    mode: "choice" | "explore";
    prompt: StudyPair;
    options: { label: StudyPair; feedback: StudyPair }[];
    correct: number | null;
  } | null;
  supplement?: StudyPart[];
};
export type MapReview = {
  sources?: Record<string, string>;
  goals_zh?: string[];
  gaps_zh?: string[];
  token?: string;
  goals?: string[];
  gaps?: string[];
  draft?: {
    teaching?: Record<string, number[]>[];
    insights?: {
      title: StudyPair;
      expectation: StudyPair;
      limit: StudyPair;
      check: StudyPair;
      citations: { passage: number; quote: string }[];
    }[];
    priorities?: {
      node: string;
      concept: StudyPair;
      depth: StudyPriority["depth"];
    }[];
    nodes: {
      id: string;
      title: string;
      title_zh?: string;
      meaning: string;
      meaning_zh?: string;
      group: string;
      refs: number[];
      guide?: StudyGuide | null;
      parts?: StudyPart[];
    }[];
    groups: { id: string; name: string; name_zh?: string }[];
    cues?: {
      node: string;
      passage: number;
      kind:
        | "exam_mention"
        | "class_question"
        | "discussion"
        | "rubric"
        | "reading"
        | "explanation";
      question: string;
      question_zh: string;
      expectation: string;
      expectation_zh: string;
      quote: string;
    }[];
    edges: unknown[];
    routes: { question: string; question_zh?: string }[];
    goals_zh?: string[];
    gaps_zh?: string[];
    goals: string[];
    gaps: string[];
  };
};
function post<T>(path: string, value: unknown) {
  return request<T>(path, { method: "POST", body: JSON.stringify(value) });
}
export type ProposedClass = {
  number: number;
  day: string;
  start: string;
  end: string | null;
  passage: number;
  quote: string;
};
export const studyAI = {
  scheduleSources: (course: number) =>
    request<{ id: number; title: string }[]>(
      `/courses/${course}/class-plan/sources`,
    ),
  schedulePreview: (course: number, provider: Provider, materials: number[]) =>
    post<{ classes: ProposedClass[] }>(
      `/courses/${course}/class-plan/preview`,
      { materials, provider, permitted: true },
    ),
  saveSchedule: (course: number, classes: ProposedClass[]) =>
    request<{ saved: number }>(`/courses/${course}/class-plan`, {
      method: "PUT",
      body: JSON.stringify({ classes }),
    }),
  sources: (course: number, offset: number) =>
    request<{ items: InputSource[]; more: boolean }>(
      `/courses/${course}/study-sources?offset=${offset}`,
    ),
  labels: (course: number, graph: boolean) =>
    request<Translations>(`/courses/${course}/map-labels?graph=${graph}`),
  review: (course: number) =>
    request<MapReview>(`/courses/${course}/map-review`),
  generate: (course: number, provider: Provider, materials: number[]) =>
    post<MapReview>(`/courses/${course}/map-review`, {
      provider,
      materials,
      permitted: true,
    }),
  apply: (course: number, token: string) =>
    post<{ added: number }>(`/courses/${course}/map-review/apply`, { token }),
  references: (course: number, concept: number) =>
    request<
      {
        id: number;
        material_id: number;
        title: string;
        locator_kind: string;
        locator_index: number;
      }[]
    >(`/courses/${course}/concepts/${concept}/references`),
  handout: (file: File) => {
    const body = new FormData();
    body.append("file", file);
    return request<{ text: string; partial: boolean }>("/handouts", {
      method: "POST",
      body,
    });
  },
  prepare: (
    course: number,
    provider: Provider,
    materials: number[],
    notes: string,
    previous: string,
    lecture?: number,
  ) =>
    post<Brief>(
      `/courses/${course}/class-brief` +
        (lecture ? `?lecture_id=${lecture}` : ""),
      { provider, materials, notes, previous, permitted: true },
    ),
  notes: (lecture: number) =>
    request<{
      brief: Brief | null;
      recap: Recap | null;
      slides: SlideNote[];
      more_slides: boolean;
    }>(`/lectures/${lecture}/notes`),
  ask: (
    lecture: number,
    provider: Provider,
    question: string,
    previous_ids: number[],
    share_brief: boolean,
    image: string | null,
  ) =>
    post<DiscussionQuestion>(`/lectures/${lecture}/discuss`, {
      provider,
      question,
      previous_ids,
      share_brief,
      image,
      permitted: true,
    }),
  summarize: (lecture: number, provider: Provider, slide_ids: number[]) =>
    post<Recap>(`/lectures/${lecture}/recap`, {
      provider,
      permitted: true,
      slide_ids,
    }),
  accept: (
    lecture: number,
    token: string,
    selected: number[],
    include_transcript = false,
  ) =>
    post<Recap>(`/lectures/${lecture}/recap/accept`, {
      token,
      selected,
      include_transcript,
    }),
};
