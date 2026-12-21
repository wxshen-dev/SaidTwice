import { Feedback } from "../../shared/ui/design/Information";
import { useConfirmation } from "../../shared/ui/design/Confirmation";
import { useCanvasRevision } from "../../shared/ui/CanvasActivity";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { FullName } from "../../shared/ui/FullName";
import { classTopic } from "./classTopic";
import { WeekSchedule, current, teachingWeeks } from "./WeekSchedule";
import { CalendarDays, Files, Plus } from "lucide-react";
import { api, type Course } from "../../shared/api";
import { type ClassSlot, type ClassContext } from "../../shared/api/live";
import { useLanguage } from "../../shared/ui/Language";

export type SetupProps = {
  onSelect: (slot: ClassSlot) => void;
  slot?: ClassSlot;
  week: number | null;
  refresh: () => void;
  changeWeek: (day: number | null) => void;
  slots: ClassSlot[];
  error: string;
};
// Changing the course resets both the timetable and any selected class.
export function ClassroomSchedule({
  course,
  children,
}: {
  course: Course | null;
  children: (props: SetupProps) => ReactNode;
}) {
  const { t } = useLanguage();
  const [revision, reload] = useState(0);
  const canvasRevision = useCanvasRevision(course?.id);
  const [week, changeWeek] = useState<number | null>(null);
  const [chosen, choose] = useState<ClassSlot>();
  const [slots, setSlots] = useState<ClassSlot[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!course) return;
    let valid = true;
    setError("");
    api
      .classSchedule(course.id)
      .then(({ slots }) => {
        if (!valid) return;
        const now = Date.now();
        const ordered = slots
          .filter((s) => s.course_id === course.id)
          .sort((a, b) => a.start.localeCompare(b.start));
        const match =
          ordered.find((s) => current(s, now)) ??
          ordered.find((s) => Date.parse(s.start) > now) ??
          ordered.at(-1);
        choose((prev) => ordered.find((s) => prev && s.start === prev.start) ?? match);
        if (!canvasRevision) changeWeek(null);
        setSlots(ordered);
      })
      .catch((e) => {
        if (valid) {
          choose(undefined);
          setSlots([]);
          setError(e.message);
        }
      });
    return () => {
      valid = false;
    };
  }, [course, revision, canvasRevision]);
  if (course && !slots)
    return <Feedback as="p">{t("Checking class times…", "正在核对课表…")}</Feedback>;
  return (
    <>
      {children({
        slots: slots ?? [],
        week,
        changeWeek,
        refresh: () => reload((n) => n + 1),
        slot: chosen,
        onSelect: choose,
        error,
      })}
    </>
  );
}

export function ClassSetup({
  course,
  onSelect,
  slots,
  slot,
  week,
  changeWeek,
  refresh,
  error,
  disabled,
  onLoading,
  onReady,
  brief,
  open,
  children,
}: SetupProps & {
  children: ReactNode;
  course: Course;
  disabled: boolean;
  onLoading: (loading: boolean) => void;
  onReady: (body: string) => void;
  brief: string;
  open: () => void;
}) {
  const { t } = useLanguage();
  const ask = useConfirmation();
  const [now, setNow] = useState(Date.now);
  const [data, setData] = useState<ClassContext>();
  const [issue, setIssue] = useState("");
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const weekFor = useMemo(() => teachingWeeks(slots), [slots]);
  const weekNumber = slot && weekFor(slot);

  const label = (s: ClassSlot) =>
    new Date(s.start).toLocaleString(t("en-US", "zh-CN"), {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }) +
    (s.end
      ? " – " +
        new Date(s.end).toLocaleTimeString(t("en-US", "zh-CN"), {
          hour: "numeric",
          minute: "2-digit",
        })
      : "");
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    let valid = true;
    onLoading(true);
    setLoading(true);
    setIssue("");
    onReady("");
    api
      .classContext(course.id, slot)
      .then((v) => {
        if (valid) {
          setData(v);
          onReady(v.background);
        }
      })
      .catch((e) => {
        if (valid) setIssue(e.message);
      })
      .finally(() => {
        if (valid) {
          onLoading(false);
          setLoading(false);
        }
      });
    return () => {
      valid = false;
    };
  }, [course.id, slot, retry, onLoading, onReady]);
  const moduleId =
    slot?.module_id ?? (loading || issue ? null : data?.module_id);
  const moduleName = data?.modules.find((m) => m.id === moduleId)?.title;
  const same = !issue && data && brief === data.background;
  const heading =
    slot?.module_title ||
    moduleName ||
    (slot
      ? t("Class ", "课堂 ") + slot.number
      : t("Course overview", "课程概览"));
  async function replaceContext(action: () => void) {
    if (
      !same &&
      brief &&
      !(await ask({
        title: t("Replace class background?", "替换课堂背景？"),
        action: t("Replace", "替换"),
        destructive: true,
        message: t(
          "Replace your edited background with the new class materials?",
          "确定用新课堂资料替换已编辑的背景吗？",
        ),
      }))
    )
      return;
    action();
  }
  return (
    <>
      <section className="session-setup panel">
        <div className="setup-title">
          <div className="schedule-line">
            <CalendarDays className="icon-tool" />
            <strong>
              {slot
                ? t("Week " + weekNumber, "第 " + weekNumber + " 周")
                : t("Class", "课堂")}
            </strong>
            {slot && <span>{label(slot)}</span>}
            {slot?.source === "announcement" && (
              <small>{t("Rescheduled", "已调课")}</small>
            )}
          </div>
          <div className="class-subject">
            <FullName
              name={heading}
              display={classTopic(heading, weekNumber)}
            />
          </div>
        </div>
        <div className="context-line">
          <Files className="icon-tool" />
          <strong>{t("Class background", "课堂背景")}</strong>
          <button disabled={loading} className="button" onClick={open}>
            <Plus className="icon-inline" />
            {t("Review or add", "查看或补充")}
          </button>
          {issue ? (
            <Feedback as="span" tone="error">
              <button
                className="text-action context-retry"
                title={issue}
                aria-label={
                  t("Retry loading class background", "重试加载课堂背景") +
                  " · " +
                  issue
                }
                onClick={() => replaceContext(() => setRetry((n) => n + 1))}
              >
                {t("Load failed · Retry", "加载失败 · 重试")}
              </button>
            </Feedback>
          ) : (
            <Feedback as="span" tone={loading ? "loading" : "neutral"}>
              {loading
                ? t("Loading…", "载入中…")
                : brief
                  ? same
                    ? t(
                        (data.more ? "First " : "") +
                          data.sources.length +
                          (data.sources.length === 1
                            ? " excerpt"
                            : " excerpts"),
                        (data.more ? "前 " : "") +
                          data.sources.length +
                          " 份节选",
                      )
                    : t("Customized", "已补充")
                  : t("No excerpts", "暂无节选")}
            </Feedback>
          )}
        </div>
        {error && <Feedback as="p" tone="error">{error}</Feedback>}
        {children}
      </section>
      <WeekSchedule
        {...{ slots, slot, week, weekFor, changeWeek, now, disabled }}
        course={course}
        select={(s) => replaceContext(() => onSelect(s))}
        refresh={refresh}
        modified={!!brief && !same}
      />
    </>
  );
}
