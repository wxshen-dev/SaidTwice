import { request } from "./client";
import type { Passage } from "./officeHours";

export type Pair = { en: string; zh: string };
export type Status =
  "once" | "retry" | "unsure" | "corrected" | "due" | "help" | "reviewed";
export type Levels = Partial<Record<"definition" | "distinction", Status>>;
export type Topic = {
  id: number;
  name: Pair;
  depth: string;
  levels: Levels;
  refs: string[];
  groups: number[];
  tested: boolean;
  extra:boolean;
  seen:number;
};
export type Lesson = {
  version: string;
  step: number;
  day: string;
  topics: Topic[];
  total: number;
  covered: number;
  added: number;
  backups: number;
  missing: number;
  done: number;
  pending: number;
  due: number;
  gaps: number;
  seconds: number;
  active: boolean;
};
export type Bank = {
  today: string;
  lessons: Lesson[];
  batch: {
    key: string;
    enabled: boolean;
    count: number;
    topics: number;
    excerpts: number;
  };
};
export type Answer = number | number[] | null;
export type Feedback = {
  answer: Answer;
  correct: number | number[];
  ok: boolean;
  help: boolean;
  clue: Pair;
  chosen?: Pair;
  meaning?: Pair;
  next?: "promoted" | "repair";
  tested: Record<string, boolean>;
  corrected?: string[];
};
export type Card = {
  mode: "main" | "review" | "repair" | "interest";
  position: number;
  size: number;
  level: keyof Levels;
  source: "gpt" | "knowledge";
  kind: "choice" | "tf" | "match";
  question: Pair;
  choices: Pair[];
  clues: Pair[];
  references: number;
  help: boolean;
  feedback: Feedback | null;
};
export type Move = {
  action: "start" | "answer" | "sources" | "next" | "pause" | "skip";
  answer?: Answer;
  interests?: Record<number, number>;
  first?: number;
};
type Result = { lesson: Lesson; card: Card | null; refs: Passage[] };
const base = (course: number) => "/courses/" + course + "/checks";
export const checks = {
  bank: (course: number) => request<Bank>(base(course)),
  levels: (course: number) =>
    request<Record<string, Levels>>(base(course) + "/levels"),
  move: (course: number, lesson: Lesson, move: Move, seconds: number) =>
    request<Result>(base(course) + "/" + lesson.version, {
      method: "POST",
      body: JSON.stringify({ ...move, step: lesson.step, seconds }),
    }),
  refill: (course: number, key: string) =>
    request<{ added: number }>(base(course) + "/refill", {
      method: "POST",
      body: JSON.stringify({
        ticket: crypto.randomUUID(),
        permitted: true,
        provider: "codex_cli",
        key,
      }),
    }),
};
