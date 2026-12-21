import { FullName } from "../../shared/ui/FullName";
import { EmptyState } from "../../shared/ui/design/Information";
import { useState, type CSSProperties } from "react";
import { Link } from "react-router";
import {
  BookOpen,
  ClipboardCheck,
  CalendarDays,
  Mic,
  NotebookTabs,
  PanelLeft,
} from "lucide-react";
import { useLanguage } from "../../shared/ui/Language";
import { StudyDialog } from "../../shared/ui/StudyInputs";
import {
  asDate,
  dayOf,
  days,
  digestTitle,
  groupBy,
  monday,
  month,
  monthStart,
  dateNumber,
  priority,
  shortDate,
  type CourseLabel,
  type Entry,
  type Translate,
  type Term,
} from "./calendar";

const kinds = {
  class: ["Class", "上课", PanelLeft],
  reading: ["Reading due", "阅读截止", BookOpen],
  discussion: ["Discussion due", "讨论截止", ClipboardCheck],
  assignment: ["Assignment due", "作业截止", NotebookTabs],
  exam: ["Exam due", "考试截止", ClipboardCheck],
  quiz: ["Quiz due", "测验截止", ClipboardCheck],
  off: ["No class", "停课", CalendarDays],
  activity: ["Deadline", "截止", ClipboardCheck],
} as const;
function eventLabel(item: Entry) {
  return item.online
    ? (["Online class", "线上课", Mic] as const)
    : kinds[item.kind];
}
const sources = {
  reviewed: ["Reviewed timetable", "已确认课表"],
  announcement: ["Announcement", "课程通知"],
  syllabus: ["Syllabus", "课程大纲"],
  course_material: ["Course material", "课程资料"],
  canvas_assignment: ["Canvas assignment", "Canvas 作业"],
  canvas_quiz: ["Canvas quiz", "Canvas 测验"],
  manual: ["Manual entry", "手动记录"],
};
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const chinese = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
function weekday(day: number, t: Translate) {
  const i = day - monday(day);
  return t(weekdays[i], chinese[i]);
}
export function CourseMark({ course }: { course: CourseLabel }) {
  return (
    <i
      className="agenda-dot"
      style={{ backgroundColor: course.color }}
      aria-hidden
    />
  );
}

function Details({ item, close }: { item: Entry; close: () => void }) {
  const { t } = useLanguage();
  const [en, zh] = eventLabel(item);
  const material = item.kind === "class" || item.kind === "off";
  const [source, cn] = sources[item.source];
  return (
    <StudyDialog title={t(en, zh)} onClose={close}>
      <div className="agenda-details">
        <span className="scene-art" data-art="campus" aria-hidden />
        <p>
          {asDate(item.day).toLocaleDateString(t("en-US", "zh-CN"), {
            dateStyle: "full",
            timeZone: "UTC",
          })}{" "}
          {item.time}
        </p>
        <FullName
          compact
          name={item.original || item.title}
          display={item.title || item.original}
        />
        <p>
          {[item.course.code, item.course.name, item.course.term]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {item.previous && (
          <p>
            {t("Moved from", "原定")}{" "}
            {item.previous.toLocaleString(t("en-US", "zh-CN"), {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </p>
        )}
        <p>
          {t(source, cn)} ·{" "}
          {material ? t("Material", "资料") : t("Event", "事项")} #{item.id}
        </p>
      </div>
    </StudyDialog>
  );
}

function EventRow({ item, open }: { item: Entry; open: () => void }) {
  const { t, language } = useLanguage();
  const [en, zh, Icon] = eventLabel(item);
  const title =
    item.kind === "off" ? t("No class scheduled", "当天停课") : item.title;
  // Keep a distinguishing section or version number visible even when the subject clips.
  const suffix = title.match(
    /(?:\s*#?\d+(?:\.\d+)*[a-z]?|第\s*\d+\s*[轮版次讲章])$/i,
  )?.[0];
  return (
    <button
      className="agenda-row list-row"
      aria-haspopup="dialog"
      onClick={open}
    >
      <time>{item.time || t("All day", "全天")}</time>
      <span className="agenda-code" style={{ color: item.course.color }}>
        <CourseMark course={item.course} />
        <b>{item.course.label}</b>
      </span>
      <span className="agenda-subject">
        <strong>{suffix ? title.slice(0, -suffix.length) : title}</strong>
        {suffix && <b className="agenda-suffix">{suffix}</b>}
        {item.previous && (
          <em>
            {t("Moved from ", "原定 ")}
            {weekday(dayOf(item.previous), t)}
          </em>
        )}
      </span>
      <span className="agenda-kind">
        <Icon className="icon-tool" />
        <span>
          {t(en, zh)}
          {language === "bilingual" && <small lang="zh-CN">{zh}</small>}
        </span>
      </span>
    </button>
  );
}

type CalendarProps = {
  anchor: number;
  today: number;
  dates: Map<number, Entry[]>;
  openDay: (day: number) => void;
};
function Beads({ rows }: { rows: Entry[] }) {
  const courses = [...new Set(rows.map((r) => r.course))];
  return (
    <span className="agenda-beads">
      {courses.slice(0, 3).map((c) => (
        <CourseMark key={c.id} course={c} />
      ))}
      {courses.length > 3 && "+"}
    </span>
  );
}

export function AgendaList({
  anchor,
  start,
  today,
  dates,
  openDay,
  single,
}: CalendarProps & { start: number; single: boolean }) {
  const { t } = useLanguage();
  const [detail, setDetail] = useState<Entry>();
  const range = single
    ? [anchor]
    : days(start).filter((day) => day === today || dates.has(day));
  const empty = !range.some((day) => dates.has(day));
  const available = [...dates.keys()];
  const next = available.find((day) => day > (single ? anchor : start + 6));
  const nearest = next ?? available.at(-1);
  const rows = (day: number) =>
    dates
      .get(day)
      ?.map((item, i) => (
        <EventRow key={i} item={item} open={() => setDetail(item)} />
      ));
  const blank = (
    <EmptyState as="div" variant="inline" className="agenda-empty">
      {single
        ? t("No classes or deadlines listed.", "当天没有已记录的课或截止事项。")
        : t(
            "No classes or deadlines listed this week.",
            "这周没有已记录的课或截止事项。",
          )}
      {nearest != null && (
        <button onClick={() => openDay(nearest)}>
          {next != null
            ? t("Next event", "下次安排")
            : t("Last event", "上次安排")}{" "}
          · {shortDate(nearest)} →
        </button>
      )}
      {!dates.size && (
        <Link to="/courses">{t("My courses", "我的课程")} →</Link>
      )}
    </EmptyState>
  );
  return (
    <>
      {single && (
        <div className="agenda-strip">
          {days(monday(anchor)).map((d) => (
            <button
              key={d}
              aria-pressed={d === anchor}
              aria-current={d === today ? "date" : undefined}
              onClick={() => openDay(d)}
            >
              {weekday(d, t)}
              <b lang="en">{dateNumber(d)}</b>
              <Beads rows={dates.get(d) ?? []} />
            </button>
          ))}
        </div>
      )}
      {single
        ? (rows(anchor) ?? blank)
        : !range.length
          ? blank
          : range.map((day) => (
              <section key={day} className="agenda-day">
                <h2>
                  <button
                    onClick={() => openDay(day)}
                    aria-current={day === today ? "date" : undefined}
                  >
                    <b lang="en">{dateNumber(day)}</b>
                    <span>
                      {day === today ? t("Today", "今天") : weekday(day, t)}
                      {day === today && <small>{weekday(day, t)}</small>}
                    </span>
                  </button>
                </h2>
                <div>
                  {rows(day) ??
                    (empty ? (
                      blank
                    ) : (
                      <EmptyState
                        as="p"
                        variant="inline"
                        className="agenda-empty"
                      >
                        {t(
                          "Nothing scheduled today.",
                          "今天没有已记录的安排。",
                        )}
                      </EmptyState>
                    ))}
                </div>
              </section>
            ))}
      {detail && <Details item={detail} close={() => setDetail(undefined)} />}
    </>
  );
}

function Digest({
  rows,
  monthly = false,
}: {
  rows: Entry[];
  monthly?: boolean;
}) {
  const { t } = useLanguage();
  if (!rows.length)
    return (
      <span aria-hidden className="agenda-void">
        –
      </span>
    );
  const main = rows.reduce((a, b) => (priority(a) <= priority(b) ? a : b));
  const { course, kind } = main;
  const [en, zh] = kinds[kind];
  const label =
    kind === "class" || kind === "reading" || kind === "discussion"
      ? t(en, zh)
      : digestTitle(main.title);
  const title = main.previous ? t("Moved", "调课") : label;
  return (
    <span className="agenda-digest" style={{ color: course.color }}>
      {monthly && (
        <>
          <CourseMark course={course} />
          <b>{course.short}</b>
        </>
      )}
      <span
        className={priority(main) === 0 || main.previous ? "urgent" : undefined}
      >
        {title}
      </span>
      {!monthly && rows.length > 1 && <small>+{rows.length - 1}</small>}
    </span>
  );
}

export function Month({ anchor, today, dates, openDay }: CalendarProps) {
  const { t } = useLanguage();
  const start = monday(monthStart(anchor));
  const length = monday(monthStart(anchor, 1) - 1) + 7 - start;
  return (
    <div
      className="agenda-month"
      style={{ "--rows": length / 7 } as CSSProperties}
    >
      {weekdays.map((name, i) => (
        <span key={name}>{t(name, chinese[i])}</span>
      ))}
      {days(start, length).map((d) => {
        const rows = dates.get(d) ?? [];
        const adjacent = month(d) !== month(anchor);
        const summaries = [...groupBy(rows, (e) => e.course).values()];
        if (summaries.length > 3) {
          const rank = (group: Entry[]) => Math.min(...group.map(priority));
          summaries.sort((a, b) => rank(a) - rank(b));
        }
        return (
          <button
            key={d}
            className={adjacent ? "adjacent" : undefined}
            aria-pressed={d === anchor}
            aria-current={d === today ? "date" : undefined}
            aria-label={
              shortDate(d) +
              " · " +
              rows.length +
              t(" events", " 项") +
              " " +
              summaries.map((g) => g[0].course.label).join(", ")
            }
            onClick={() => openDay(d)}
          >
            <span className="agenda-number">
              <b>{adjacent ? shortDate(d) : dateNumber(d)}</b>
              {rows.length > 0 && (
                <small>
                  {rows.length}
                  {t(" events", " 项")}
                </small>
              )}
            </span>
            {summaries.slice(0, 3).map((group) => (
              <Digest key={group[0].course.id} rows={group} monthly />
            ))}
            {rows.length > 0 && (
              <span className="agenda-count">
                <Beads rows={rows} />
                <small>
                  {rows.length}
                  {t("", " 项")}
                </small>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function Semester({
  anchor,
  today,
  dates,
  term,
  courses,
  openWeek,
}: Omit<CalendarProps, "openDay"> & {
  term: Term;
  courses: CourseLabel[];
  openWeek: (day: number) => void;
}) {
  const { t } = useLanguage();
  const first = monday(term.first);
  const count = (monday(term.last) - first) / 7 + 1;
  return (
    <div
      className="agenda-term"
      style={{ "--cols": courses.length } as CSSProperties}
    >
      <div className="agenda-band">
        <span>{t("Week of", "周起始")}</span>
        {courses.map((c) => (
          <b key={c.id} style={{ color: c.color }}>
            <CourseMark course={c} />
            {c.label}
          </b>
        ))}
      </div>
      {Array.from({ length: count }, (_, i) => {
        const d = first + i * 7;
        const groups = groupBy(
          days(d).flatMap((day) => dates.get(day) ?? []),
          (item) => item.course,
        );
        return (
          <button
            key={d}
            className={
              "agenda-band" +
              (i === 0 || month(d - 7) !== month(d) ? " divider" : "")
            }
            aria-pressed={monday(anchor) === d}
            aria-current={monday(today) === d ? "date" : undefined}
            onClick={() => openWeek(d)}
          >
            <span>
              <span>{shortDate(d)}</span>
              <span className="agenda-end"> – {shortDate(d + 6)}</span>
            </span>
            {courses.map((c) => (
              <Digest key={c.id} rows={groups.get(c) ?? []} />
            ))}
          </button>
        );
      })}
    </div>
  );
}
