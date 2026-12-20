import type { Draft, Paper, Question } from "../../shared/api/papers";

export const clock = (ms: number) => {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
};
export function questionName(name: string, i: number) {
  const prefix = String(i + 1) + ". ";
  return name.startsWith(prefix) ? name.slice(prefix.length) : name;
}
export const max = (q: Question) => q.parts.reduce((n, p) => n + p.max, 0);
export const keyOf = (i: number, j: number) => i + 1 + "." + (j + 1);
export function marks(p: Paper, i: number, j: number) {
  return p.report![keyOf(i, j)].scores.reduce((x, y) => x + y, 0);
}
export function earned(p: Paper, i: number) {
  return p.questions[i].parts.reduce((n, _, j) => n + marks(p, i, j), 0);
}
export function written(p: Paper, d: Partial<Draft>) {
  return p.questions.some((q, i) =>
    q.parts.some(
      (part, j) => part.kind === "write" && d.answers?.[keyOf(i, j)]?.trim(),
    ),
  );
}
