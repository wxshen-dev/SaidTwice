import { EmptyState, Feedback } from "../../shared/ui/design/Information";
import { PageHeader } from "../../shared/ui/PageHeading";
import { Tabs } from "../../shared/ui/design/Tabs";
import { useCanvasRevision } from "../../shared/ui/CanvasActivity";
import { CanvasUpdates } from "../../shared/ui/CanvasUpdates";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { api, type AgendaPage } from "../../shared/api";
import { useLanguage } from "../../shared/ui/Language";
import { FullName } from "../../shared/ui/FullName";
import {
  asDate,
  calendar,
  dayOf,
  groupBy,
  iso,
  monthStart,
  dateNumber,
  nearestTerm,
  parseDay,
  termRanges,
  views,
  type View,
} from "./calendar";
import { AgendaList, Month, Semester, CourseMark } from "./AgendaViews";
import { AgendaScope } from "./AgendaScope";
import "./today.css";

function useToday() {
  const [today, setToday] = useState(() => dayOf(new Date()));
  useEffect(() => {
    const now = new Date();
    const midnight = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
    );
    const timer = setTimeout(
      () => setToday(dayOf(new Date())),
      midnight.getTime() - now.getTime() + 1,
    );
    return () => clearTimeout(timer);
  }, [today]);
  return today;
}

export function Today() {
  const { t } = useLanguage();
  const revision = useCanvasRevision();
  const [data, setData] = useState<AgendaPage>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api
      .agenda(controller.signal)
      .then(setData)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [attempt, revision]);

  if (!data)
    return (
      <>
        <PageHeader>
          <h1 lang="en">Today</h1>
        </PageHeader>
        {failed ? (
          <Feedback as="p" tone="error">
            {t("Couldn't load the schedule.", "无法加载日程。")}{" "}
            <button
              className="button"
              onClick={() => {
                setFailed(false);
                retry((n) => n + 1);
              }}
            >
              {t("Retry", "重试")}
            </button>
          </Feedback>
        ) : (
          <Feedback as="p" tone="loading">
            {t("Loading schedule…", "正在加载日程…")}
          </Feedback>
        )}
      </>
    );
  return <Agenda data={data} />;
}

function Agenda({ data }: { data: AgendaPage }) {
  const { t, language } = useLanguage();
  const today = useToday();
  const [params, setParams] = useSearchParams();
  const raw = params.get("view");
  const view: View = raw && Object.hasOwn(views, raw) ? (raw as View) : "week";
  const anchor = parseDay(params.get("date"), today);
  const from = parseDay(params.get("from"), anchor);
  const start = from <= anchor && from > anchor - 7 ? from : anchor;
  const { courses, entries } = useMemo(
    () => calendar(data, t),
    [data, language],
  );
  const selected = courses.find((c) => c.id === Number(params.get("course")));
  const { dates, terms } = useMemo(() => {
    const visible = selected
      ? entries.filter((e) => e.course === selected)
      : entries;
    return {
      dates: groupBy(visible, (e) => e.day),
      terms: termRanges(visible),
    };
  }, [entries, selected]);
  const term = nearestTerm(terms, anchor);
  const locale = t("en-US", "zh-CN");
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options });
  const year = asDate(anchor).getUTCFullYear();
  const crossYear =
    view === "week" &&
    asDate(start).getUTCFullYear() !== asDate(start + 6).getUTCFullYear();
  const dayFormat = format({
    month: crossYear ? "numeric" : "short",
    day: "numeric",
    year: crossYear
      ? "2-digit"
      : year !== asDate(today).getUTCFullYear()
        ? "numeric"
        : undefined,
  });
  const months = format({ month: "short", year: "numeric" });
  const names = new Set(
    term && Array.from(term.courses, (c) => c.term?.trim()),
  );
  const termTitle = term
    ? (names.size === 1 && [...names][0]) ||
      months.formatRange(asDate(term.first), asDate(term.last))
    : t("Term", "学期");
  const title = {
    day: dayFormat.format(asDate(anchor)),
    week: dayFormat
      .formatRange(asDate(start), asDate(start + 6))
      .replace(/\s+–\s+/g, "–"),
    month: format({ month: "long", year: "numeric" }).format(asDate(anchor)),
    term: termTitle,
  }[view];

  function go(
    next: View,
    date = anchor,
    week = start,
    id: number | null = selected?.id ?? null,
  ) {
    const search = new URLSearchParams();
    if (next !== "week") search.set("view", next);
    if (date !== today) search.set("date", iso(date));
    if (week < date && date < week + 7) search.set("from", iso(week));
    if (id) search.set("course", String(id));
    setParams(search);
  }
  function shift(by: number) {
    if (view === "day") return anchor + by;
    if (view === "week") return start + by * 7;
    if (view === "month")
      return Math.min(
        monthStart(anchor, by) + dateNumber(anchor) - 1,
        monthStart(anchor, by + 1) - 1,
      );
    return term ? terms[terms.indexOf(term) + by]?.first : undefined;
  }
  const previous = shift(-1);
  const next = shift(1);
  const reset = view === "term" ? "week" : view;
  const openDay = (date: number) => go("day", date);
  function sheet() {
    if (!courses.length)
      return (
        <EmptyState as="p" variant="inline" className="agenda-empty">
          <Link to="/courses">{t("Add a course", "添加课程")} →</Link>
        </EmptyState>
      );
    const common = { anchor, today, dates };
    if (view === "month") return <Month {...common} openDay={openDay} />;
    if (view === "term") {
      if (!term)
        return (
          <EmptyState as="p" variant="inline" className="agenda-empty">
            {t("No dated events yet.", "还没有带日期的安排。")}
          </EmptyState>
        );
      return (
        <Semester
          {...common}
          term={term}
          courses={courses.filter((c) => term.courses.has(c))}
          openWeek={(date) => go("week", date, date)}
        />
      );
    }
    return (
      <AgendaList
        {...common}
        start={start}
        openDay={openDay}
        single={view === "day"}
      />
    );
  }
  return (
    <>
      <PageHeader className="agenda-heading">
        <h1 lang="en">Today</h1>
        <div className="agenda-range">
          <button
            className="button icon-only quiet"
            disabled={previous == null}
            aria-label={t("Previous", "上一段")}
            onClick={() => go(view, previous)}
          >
            <ChevronLeft className="icon-tool" />
          </button>
          <strong aria-live="polite" title={title}>
            {title}
          </strong>
          <button
            className="button icon-only quiet"
            disabled={next == null}
            aria-label={t("Next", "下一段")}
            onClick={() => go(view, next)}
          >
            <ChevronRight className="icon-tool" />
          </button>
          <button
            className="button agenda-reset"
            disabled={
              view !== "term" && (view === "week" ? start : anchor) === today
            }
            onClick={() => go(reset, today, today)}
          >
            {t("Today", "今天")}
          </button>
        </div>
        <AgendaScope
          courses={courses}
          selected={selected}
          heading={termTitle}
          choose={(id) => go(view, anchor, start, id)}
        />
        <Tabs
          className="agenda-scales"
          role="group"
          aria-label={t("Time range", "时间范围")}
        >
          {(Object.keys(views) as View[]).map((v) => (
            <button key={v} aria-pressed={view === v} onClick={() => go(v)}>
              {t(views[v][0], views[v][1])}
            </button>
          ))}
        </Tabs>
      </PageHeader>
      <CanvasUpdates labels={new Map(courses.map((c) => [c.id, c.label]))} />
      {data.truncated && (
        <Feedback as="p" tone="error">
          {t(
            "Only the first 10,000 deadlines per course batch are shown.",
            "每批课程只显示最早的 10,000 个截止事项。",
          )}
        </Feedback>
      )}
      <section className="agenda panel" aria-label={title} data-view={view}>
        <div
          className="agenda-scroll motion-fade"
          key={[view, start, anchor, selected?.id].join("-")}
        >
          {sheet()}
        </div>
      </section>
      <footer className="agenda-footer">
        {view === "month" && !selected && (
          <div className="agenda-legend">
            {courses.map((course) => (
              <span key={course.id}>
                <CourseMark course={course} />
                {course.label}
              </span>
            ))}
          </div>
        )}
        <div className="agenda-scope">
          {t("Local time", "本地时间")}
          {selected && (
            <>
              ·{" "}
              <FullName
                name={[selected.code, selected.name, selected.term]
                  .filter(Boolean)
                  .join(" · ")}
                display={selected.label}
              />
            </>
          )}
        </div>
        {view === "month" &&
          t("Select a date to see the day.", "点日期查看当天安排。")}
        {view === "term" &&
          t(
            "Select a week for details. +n counts other events.",
            "点一周查看日程，+ 数字表示其他安排。",
          )}
      </footer>
    </>
  );
}
