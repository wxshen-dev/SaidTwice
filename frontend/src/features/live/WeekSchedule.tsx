import { EmptyState } from "../../shared/ui/design/Information";
import { useState, useRef, useLayoutEffect } from "react";
import { ScheduleBuilder } from "./ScheduleBuilder";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Course } from "../../shared/api";
import type { ClassSlot } from "../../shared/api/live";
import { useLanguage } from "../../shared/ui/Language";
import { classTopic } from "./classTopic";
import "./week-schedule.css";

function days(time: number, offset: number) {
  const date = new Date(time);
  date.setDate(date.getDate() + offset);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}
function monday(time: number) {
  return days(time, -((new Date(time).getDay() + 6) % 7));
}
// Timetables can number individual meetings instead of teaching weeks.
// Keep the source number intact for looking up modules and notices.
export function teachingWeeks(slots: ClassSlot[]) {
  const weeks = new Map<number, number>();
  let multiple = false;
  for (const slot of slots) {
    if (slot.source === "announcement") continue;
    const key = monday(Date.parse(slot.start));
    const prior = weeks.get(key);
    if (prior === undefined) weeks.set(key, slot.number);
    else if (prior !== slot.number) multiple = true;
  }
  // One rescheduled meeting must not renumber the rest of the term.
  if (!multiple) return (slot: ClassSlot) => slot.number;
  let number = slots[0].number;
  for (const key of weeks.keys()) weeks.set(key, number++);
  return (slot: ClassSlot) =>
    weeks.get(monday(Date.parse(slot.start))) ?? slot.number;
}

export function current(slot: ClassSlot, time: number) {
  return (
    !!slot.end && Date.parse(slot.start) <= time && time < Date.parse(slot.end)
  );
}

export function WeekSchedule({
  slots,
  weekFor,
  slot,
  week,
  changeWeek,
  now,
  disabled,
  select,
  course,
  refresh,
  modified,
}: {
  slots: ClassSlot[];
  weekFor: (slot: ClassSlot) => number;
  slot?: ClassSlot;
  week: number | null;
  changeWeek: (day: number | null) => void;
  now: number;
  disabled: boolean;
  select: (s: ClassSlot) => void;
  course: Course;
  refresh: () => void;
  modified: boolean;
}) {
  const { t } = useLanguage();
  const [building, setBuilding] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = list.current!;
    function alignRow() {
      const picked = el.querySelector<HTMLElement>(
        ".class-row[data-picked=true]",
      );
      if (!picked) return;
      const height = picked.offsetHeight;
      const before = Math.max(
        0,
        Math.floor((el.clientHeight / height - 1) / 2),
      );
      el.scrollTop +=
        picked.getBoundingClientRect().top -
        el.getBoundingClientRect().top -
        before * height;
    }
    alignRow();
    const resize = new ResizeObserver(alignRow);
    resize.observe(el);
    return () => resize.disconnect();
  }, [week, slots]);
  const locale = t("en-US", "zh-CN");
  const start = monday(week ?? now);
  const end = days(start, 7);
  const inWeek = (s: ClassSlot) =>
    Date.parse(s.start) >= start && Date.parse(s.start) < end;
  const future = slots.find((s) => Date.parse(s.end ?? s.start) > now);
  const rows = week === null ? slots : slots.filter(inWeek);
  const range = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
  }).formatRange(start, days(end, -1));
  const clock = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
  });
  const day = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    weekday: "short",
  });
  const jump = slots.find((s) => current(s, now)) ?? future ?? slots.at(-1);
  return (
    <section
      className="panel week-schedule"
      aria-label={t("Class schedule", "课程表")}
    >
      <header className="schedule-tools">
        {!slots.length && <strong>{t("Class schedule", "课程表")}</strong>}
        {!!slots.length && (
          <div className="week-controls">
            <div>
              {week !== null && (
                <button
                  className="button icon-only quiet"
                  aria-label={t("Previous week", "上一周")}
                  onClick={() => changeWeek(days(start, -7))}
                >
                  <ChevronLeft className="icon-tool" />
                </button>
              )}
              <strong aria-live="polite">
                {week === null
                  ? t("All classes", "全部课堂") + " · " + slots.length
                  : range}
              </strong>
              {week !== null && (
                <button
                  className="button icon-only quiet"
                  aria-label={t("Next week", "下一周")}
                  onClick={() => changeWeek(end)}
                >
                  <ChevronRight className="icon-tool" />
                </button>
              )}
            </div>
            <div>
              <button
                className="button"
                aria-pressed={week !== null && start === monday(now)}
                onClick={() => changeWeek(now)}
              >
                {t("This week", "本周")}
              </button>
              {week !== null && (
                <button className="button" onClick={() => changeWeek(null)}>
                  {t("All", "全部")}
                </button>
              )}
            </div>
          </div>
        )}
        <button
          className="button"
          disabled={disabled || modified}
          onClick={() => setBuilding(true)}
        >
          {t("Build schedule with AI", "AI 整理课表")}
        </button>
      </header>
      <div
        ref={list}
        className="class-list motion-fade"
        key={week === null ? "all" : start}
      >
        {rows.map((s) => {
          const live = current(s, now);
          const weekNumber = weekFor(s);
          const name =
            s.module_title || t("Class ", "第 ") + s.number + t("", " 节");
          return (
            <div
              key={s.course_id + "-" + s.start + "-" + s.number}
              className="class-row list-row"
              data-picked={slot === s}
            >
              <button
                className="class-pick"
                aria-pressed={slot === s}
                disabled={disabled}
                onClick={() => {
                  if (slot !== s) select(s);
                }}
                title={name}
              >
                <strong className="class-week">
                  {t("Week " + weekNumber, "第 " + weekNumber + " 周")}
                </strong>
                <span className="class-date">
                  {day.format(Date.parse(s.start))}
                </span>
                <span className="class-time">
                  {clock.format(Date.parse(s.start))}
                  {s.end && " – " + clock.format(Date.parse(s.end))}
                </span>
                <strong className="class-topic">
                  {classTopic(name, weekNumber)}
                </strong>
                {live && (
                  <b className="class-now">{t("Current class", "当前课程")}</b>
                )}
              </button>
            </div>
          );
        })}
        {!rows.length && (
          <EmptyState as="div" variant="inline" className="week-empty">
            <span>
              {slots.length
                ? t("No classes this week", "本周没有课")
                : t("No scheduled classes", "暂无课表")}
            </span>
            {jump && (
              <button className="button" onClick={() => changeWeek(Date.parse(jump.start))}>
                {future ? t("Next class", "下节课") : t("Last class", "上节课")}
              </button>
            )}
          </EmptyState>
        )}
      </div>
      {building && (
        <ScheduleBuilder
          course={course}
          reviewed={slots.some((s) => s.source === "reviewed")}
          close={() => setBuilding(false)}
          refresh={refresh}
        />
      )}
    </section>
  );
}
