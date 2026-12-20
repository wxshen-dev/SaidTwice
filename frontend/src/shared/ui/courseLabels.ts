import type { Course } from "../api";

type CourseIdentity = Pick<Course, "id" | "code" | "name">;

const colors = ["mint", "blue", "violet", "ochre", "rose", "teal", "olive"];
export const courseColor = (index: number) => colors[index % colors.length];

function shortCode({ code, name }: CourseIdentity) {
  const part = code?.match(/\b([a-z]{2,})[\s-]+(\d{2,}[a-z]?)\b/i);
  if (part) return part[1] + " " + part[2];
  const full = code?.trim() || name.trim();
  return full.length > 14 ? full.slice(0, 8) + "…" + full.slice(-4) : full;
}

// Disambiguate sections only when the compact codes collide.
export function courseLabels(courses: CourseIdentity[]) {
  const labels = courses.map(shortCode);
  const counts = new Map<string, number>();
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);

  const used = new Set<string>();
  const byId = new Map<number, string>();
  courses.forEach((course, i) => {
    let label = labels[i];
    if (counts.get(label)! > 1) {
      label += course.code?.match(/\d[a-z]?(\.\d+)\b/i)?.[1] ?? "";
    }
    if (used.has(label)) label = "#" + course.id + " " + label;
    used.add(label);
    byId.set(course.id, label);
  });
  return byId;
}
