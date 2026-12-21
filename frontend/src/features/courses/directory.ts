import type { Course, CourseFolder, CourseSource } from "../../shared/api";
import { courseColor, courseLabels } from "../../shared/ui/courseLabels";

export type OpenCourse = (
  course: Course,
  source?: Pick<CourseSource, "material_id" | "passage_id">,
) => void;
type Translate = (en: string, zh: string) => string;
type Slot = CourseFolder["slots"][number];

export function short(text: string, length: number) {
  if (text.length <= length) return text;
  const tail = Math.floor(length / 3);
  return text.slice(0, length - tail - 1).trimEnd() + "…" + text.slice(-tail);
}

function topic(name: string) {
  const title = name
    .trim()
    .replace(/^Introduction to /i, "Intro to ")
    .replace(/\b([A-Z]{1,4}) and ([A-Z]{1,4})\b/g, "$1&$2");
  const main = title.split(/:\s+|：|\s+[|–—]\s+/)[0];
  const limit = /[\u3000-\u9fff]/.test(title) ? 14 : 30;
  return short(title.length > limit && main.length >= 4 ? main : title, limit);
}

const order = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});
export function catalog(courses: CourseFolder[], selected: number | null) {
  const groups = new Map<string, { start: number; end: number }>();
  const labels = courseLabels(courses);
  const folders = courses
    .map((course, index) => {
      const term = course.term?.trim() || "";
      const range = groups.get(term) ?? { start: Infinity, end: -Infinity };
      for (const slot of course.slots) {
        range.start = Math.min(range.start, Date.parse(slot.start));
        range.end = Math.max(range.end, Date.parse(slot.end || slot.start));
      }
      groups.set(term, range);
      const label = labels.get(course.id)!;
      const title = topic(course.name);
      const search = [
        course.code,
        course.name,
        course.instructor,
        term,
        label,
        title,
      ]
        .join(" ")
        .toLocaleLowerCase();
      const art = ["library", "book", "campus"][index % 3];
      return { course, label, title, search, term, color: courseColor(index), art };
    })
    .sort((a, b) => order.compare(a.label, b.label));
  const terms = Array.from(groups.keys()).sort(
    (a, b) =>
      Number(!a) - Number(!b) ||
      groups.get(b)!.end - groups.get(a)!.end ||
      order.compare(a, b),
  );
  const now = Date.now();
  const current = terms.filter((name) => {
    const range = groups.get(name)!;
    return name && range.start <= now && range.end >= now;
  });
  const active = folders.find((f) => f.course.id === selected);
  return {
    folders,
    terms,
    initial: current.length === 1 ? current[0] : active?.term || null,
  };
}

const clock = (d: Date) => d.toTimeString().slice(0, 5);
const hours = (s: Pick<Slot, "start" | "end">) =>
  clock(new Date(s.start)) + (s.end ? "–" + clock(new Date(s.end)) : "");
export function dated(s: Pick<Slot, "start" | "end">, locale: string) {
  return (
    new Date(s.start).toLocaleDateString(locale, {
      month: "short",
      day: "numeric",
      weekday: "short",
    }) +
    "  " +
    hours(s)
  );
}

export function weeklyTime(
  item: CourseFolder["weekly"][number],
  locale: string,
) {
  const day = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"].indexOf(
    item.day,
  );
  // Use a Sunday as the locale formatter’s reference, without creating a class date.
  const label = new Date(1970, 0, 4 + day).toLocaleDateString(locale, {
    weekday: "short",
  });
  return label + "  " + item.start.slice(0, 5) + "–" + item.end.slice(0, 5);
}

export function meeting(
  { slots, weekly }: CourseFolder,
  locale: string,
  t: Translate,
) {
  if (!slots.length) {
    if (!weekly.length) return t("Schedule not listed", "暂无课表");
    if (weekly.length === 1) return weeklyTime(weekly[0], locale);
    return t("Multiple meeting times", "多个上课时间");
  }
  if (slots.length === 1) return dated(slots[0], locale);
  const counts = new Map<string, number>();
  for (const slot of slots) {
    if (slot.previous_start) continue;
    const key =
      new Date(slot.start).toLocaleDateString(locale, { weekday: "short" }) +
      "  " +
      hours(slot);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const recurring = Array.from(counts).sort((a, b) => b[1] - a[1]);
  if (recurring.length === 1 && recurring[0][1] === slots.length)
    return recurring[0][0];
  if (
    recurring.length === 2 &&
    recurring.every(([, count]) => count > 1) &&
    slots.every((s) => !s.previous_start && hours(s) === hours(slots[0]))
  ) {
    return (
      recurring.map(([key]) => key.split("  ")[0]).join(" / ") +
      "  " +
      hours(slots[0])
    );
  }
  if (recurring.length && recurring[0][1] > slots.length / 2)
    return t("Usually ", "通常为") + recurring[0][0];
  return t("Varies by date", "时间不固定");
}

export function syncText(
  { linked, sync }: CourseFolder,
  t: Translate,
  locale: string,
) {
  if (!linked) return t("Local course", "本地课程");
  if (!sync) return t("Not synced yet", "尚未同步");
  const { status, time, failed } = sync;
  const elapsed = Date.now() - Date.parse(time);
  if (!failed && status !== "failed" && elapsed >= 0 && elapsed < 3600000) {
    const minutes = Math.floor(elapsed / 60000);
    return minutes
      ? t("Checked " + minutes + " min ago", minutes + " 分钟前已检查")
      : t("Just checked", "刚刚检查");
  }
  let label = t("Last sync", "上次同步");
  if (failed || status === "failed") label = t("Sync failed", "同步失败");
  else if (status === "partial") label = t("Partial sync", "部分同步");
  else if (status === "completed") label = t("Synced", "已同步");
  return (
    label +
    " · " +
    new Date(time).toLocaleDateString(locale, {
      month: "short",
      day: "numeric",
    })
  );
}
