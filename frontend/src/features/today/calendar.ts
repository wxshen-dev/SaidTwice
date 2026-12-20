import { courseColor, courseLabels } from "../../shared/ui/courseLabels";
import type { AgendaCourse, AgendaPage, Deadline } from "../../shared/api";

// Store civil days as integers. Crossing a DST boundary still moves by exactly one day.
const DAY = 86400000;
export const asDate = (day: number) => new Date(day * DAY);
export const iso = (day: number) => asDate(day).toISOString().slice(0, 10);
export const dayOf = (date: Date) =>
  Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY;
export const dateNumber = (day: number) => asDate(day).getUTCDate();
export const month = (day: number) => asDate(day).getUTCMonth() + 1;
export const shortDate = (day: number) => month(day) + "/" + dateNumber(day);
export const monday = (day: number) =>
  day - ((asDate(day).getUTCDay() + 6) % 7);
export const days = (start: number, count = 7) =>
  Array.from({ length: count }, (_, i) => start + i);
export function monthStart(day: number, offset = 0) {
  return (
    Date.UTC(asDate(day).getUTCFullYear(), month(day) - 1 + offset, 1) / DAY
  );
}
export function parseDay(value: string | null, fallback: number) {
  if (!value || !/^[1-9]\d{3}-\d\d-\d\d$/.test(value)) return fallback;
  const day = Date.parse(value) / DAY;
  return Number.isInteger(day) && iso(day) === value ? day : fallback;
}
export const views = {
  day: ["Day", "日"],
  week: ["Week", "周"],
  month: ["Month", "月"],
  term: ["Term", "学期"],
} as const;
export type View = keyof typeof views;
export type Translate = (en: string, zh: string) => string;

export type CourseLabel = AgendaCourse & {
  label: string;
  short: string;
  color: string;
};
export type EntryKind =
  | "class"
  | "reading"
  | "discussion"
  | "exam"
  | "quiz"
  | "assignment"
  | "activity"
  | "off";
export type Entry = {
  course: CourseLabel;
  day: number;
  time: string;
  title: string;
  original: string;
  kind: EntryKind;
  source: AgendaPage["slots"][number]["source"] | Deadline["origin"];
  id: number;
  previous?: Date;
  online?: boolean;
};
function clock(date: Date) {
  return date.toTimeString().slice(0, 5);
}
function deadlineKind(item: Deadline): EntryKind {
  if (item.origin === "canvas_quiz" || item.activity_kind === "quiz")
    return "quiz";
  if (item.kind === "exam") return "exam";
  switch (item.activity_kind) {
    case "reading":
    case "discussion":
      return item.activity_kind;
    case "class":
    case "preparation":
    case "appointment":
    case "activity":
      return "activity";
    default:
      return "assignment";
  }
}

// Remove structural module prefixes, keeping the unedited source in the detail dialog.
function subject(value: string) {
  const text = value.replace(/_/g, " ").replace(/\s+/g, " ").trim();
  return (
    text.replace(
      /^(?:module|session|week|lesson|lecture|unit|m)\s*#?\d+(?:\.\d+)?(?:\s*[:|–—-]\s*|\s+)(?=\S)/i,
      "",
    ) || text
  );
}

export function digestTitle(title: string) {
  const main = title.split(/\s+[-–—|]\s+|:\s+/)[0];
  return main.match(/\p{L}+ #?\d+[a-z]?$/iu)?.[0] ?? main;
}

function agendaCourses(courses: AgendaCourse[]) {
  const byId = courseLabels(courses);
  const labels = courses.map((course) => byId.get(course.id)!);
  const keys = labels.map(
    (label) => label.match(/\b\d+[a-z]?(?:\.\d+)?$/i)?.[0] || label,
  );
  const byKey = groupBy(keys, (k) => k);
  return courses.map((course, i) => {
    const label = labels[i];
    const short = byKey.get(keys[i])!.length === 1 ? keys[i] : label;
    return {
      ...course,
      label,
      short,
      color: "var(--lane-" + courseColor(i) + ")",
    };
  });
}

export function calendar(data: AgendaPage, t: Translate) {
  const courses = agendaCourses(data.courses);
  const byId = new Map(courses.map((c) => [c.id, c]));
  const entries: Entry[] = [];
  for (const item of data.deadlines) {
    const due = new Date(item.due_at);
    entries.push({
      course: byId.get(item.course_id)!,
      day: dayOf(due),
      time: clock(due),
      title:
        item.activity_kind === "reading" ? item.title : subject(item.title),
      original: item.title,
      kind: deadlineKind(item),
      source: item.origin,
      id: item.id,
    });
  }
  for (const slot of data.slots) {
    const start = new Date(slot.start);
    const original = slot.module_title || "";
    const title = subject(original);
    entries.push({
      course: byId.get(slot.course_id)!,
      day: dayOf(start),
      time: clock(start) + (slot.end ? "–" + clock(new Date(slot.end)) : ""),
      kind: "class",
      online: slot.online,
      title:
        title || t("Session " + slot.number, "第 " + slot.number + " 次课"),
      original,
      source: slot.source,
      id: slot.source_id,
      previous: slot.previous_start ? new Date(slot.previous_start) : undefined,
    });
  }
  for (const off of data.days_off) {
    entries.push({
      course: byId.get(off.course_id)!,
      day: Date.parse(off.day) / DAY,
      time: "",
      title: t("No class", "停课"),
      original: "",
      kind: "off",
      source: off.source,
      id: off.source_id,
    });
  }
  entries.sort(
    (a, b) =>
      a.day - b.day ||
      a.time.localeCompare(b.time) ||
      a.course.label.localeCompare(b.course.label),
  );
  return { courses, entries };
}

// Only use observed ranges. Overlapping courses share a grid, including across New Year.
export type Term = { first: number; last: number; courses: Set<CourseLabel> };
export function termRanges(entries: Entry[]) {
  const spans = new Map<string | number, Term>();
  for (const { course, day } of entries) {
    const key = course.term?.trim() || course.id;
    const span = spans.get(key);
    if (span) {
      span.courses.add(course);
      span.last = day;
    } else
      spans.set(key, { first: day, last: day, courses: new Set([course]) });
  }
  const terms: Term[] = [];
  for (const span of spans.values()) {
    const prev = terms.at(-1);
    if (prev && span.first <= prev.last) {
      prev.last = Math.max(prev.last, span.last);
      span.courses.forEach((c) => prev.courses.add(c));
    } else terms.push(span);
  }
  return terms;
}

export function nearestTerm(terms: Term[], day: number) {
  const distance = (s: Term) => Math.max(s.first - day, day - s.last, 0);
  let nearest: Term | undefined;
  for (const term of terms) {
    if (!nearest || distance(term) < distance(nearest)) nearest = term;
  }
  return nearest;
}

export function groupBy<T, K>(items: T[], key: (item: T) => K) {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const id = key(item);
    const group = groups.get(id);
    if (group) group.push(item);
    else groups.set(id, [item]);
  }
  return groups;
}

export function priority(item: Entry) {
  if (item.previous) return 1;
  return {
    exam: 0,
    quiz: 0,
    off: 5,
    assignment: 2,
    discussion: 3,
    activity: 4,
    class: 5,
    reading: 6,
  }[item.kind];
}
