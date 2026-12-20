// Only local identifiers survive a completed turn. Never persist the student's wording here.
import type { Lesson } from "./api/checks";

type Signal = { topics: string[]; cited: string[] };
const key = (course: number) => "saidtwice.interest." + course;
function read(course: number): Signal[] {
  return JSON.parse(localStorage.getItem(key(course)) ?? "[]");
}
export function rememberInterest(
  course: number,
  topics: string[],
  cited: string[],
) {
  localStorage.setItem(
    key(course),
    JSON.stringify([{ topics, cited }, ...read(course)].slice(0, 320)),
  );
}
export function practiceInterest(course: number, lessons: Lesson[]) {
  const counts: Record<number, number> = {};
  const topics = lessons.flatMap((l) => l.topics);
  for (const turn of read(course)) {
    const direct = topics.filter((t) => turn.topics.includes("k" + t.id));
    const cited = topics.filter((t) =>
      t.refs.some((ref) => turn.cited.includes(ref)),
    );
    const exact = direct.filter((t) => cited.includes(t));
    const matches = exact.length ? exact : direct.length ? direct : cited;
    for (const id of new Set(matches.slice(0, 4).map((t) => t.id)))
      counts[id] = (counts[id] ?? 0) + 1;
  }
  return counts;
}
