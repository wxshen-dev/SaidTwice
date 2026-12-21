import { FullName } from "../../shared/ui/FullName";
import { useLayerClose } from "../../shared/ui/dismiss";
import { Feedback } from "../../shared/ui/design/Information";
import { Input } from "../../shared/ui/design/Fields";
import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import {
  ArrowRight,
  ChevronRight,
  CloudDownload,
  NotebookPen,
} from "lucide-react";
import { api, type CourseFolder, type CourseSource } from "../../shared/api";
import { StudyDialog } from "../../shared/ui/StudyInputs";
import { useLanguage } from "../../shared/ui/Language";
import {
  dated,
  meeting,
  syncText,
  weeklyTime,
  type OpenCourse,
} from "./directory";

type Props = {
  course: CourseFolder | null;
  terms: string[];
  close: () => void;
  open: OpenCourse;
  refresh: (term?: string | null) => void;
};

function CourseForm({
  course,
  terms,
  open,
  refresh,
  back,
  busy,
  setBusy,
}: Omit<Props, "close"> & {
  back: () => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const { t } = useLanguage();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    const data = new FormData(form);
    const field = (key: string) => String(data.get(key) || "").trim() || null;
    const term = field("term"),
      instructor = field("instructor");
    setError("");
    try {
      if (!course) {
        setBusy(true);
        const created = await api.createCourse({
          name: name.trim(),
          code: field("code"),
          term,
          instructor,
        });
        if (form.isConnected) open(created);
        else refresh();
        return;
      }
      const changes: Partial<Pick<CourseFolder, "term" | "instructor">> = {};
      if (term !== course.term) changes.term = term;
      if (instructor !== course.instructor) changes.instructor = instructor;
      if (!Object.keys(changes).length) {
        back();
        return;
      }
      setBusy(true);
      await api.correctCourse(course.id, changes);
      refresh(changes.term);
    } catch {
      setBusy(false);
      setError(
        t("Couldn’t save this course. Please try again.", "保存失败，请重试。"),
      );
    }
  }
  return (
    <form onSubmit={submit} aria-busy={busy}>
      {!course && (
        <>
          <label>
            {t("Course name", "课程名称")}
            <Input
              autoFocus
              readOnly={busy}
              required
              maxLength={200}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            {t("Course code", "课程编号")}
            <Input readOnly={busy} name="code" maxLength={40} />
          </label>
        </>
      )}
      <label>
        {t("Term", "学期")}
        <Input
          autoFocus={!!course}
          readOnly={busy}
          name="term"
          defaultValue={course?.term ?? ""}
          list="shelf-terms"
          maxLength={80}
        />
      </label>
      <datalist id="shelf-terms">
        {terms.filter(Boolean).map((term) => (
          <option key={term} value={term} />
        ))}
      </datalist>
      <label>
        {t("Instructor", "授课教师")}
        <Input
          readOnly={busy}
          name="instructor"
          defaultValue={course?.instructor ?? ""}
          maxLength={160}
        />
      </label>
      <p>
        {t(
          "Leave a field blank to use information from local course materials.",
          "学期或教师留空时，将自动从本地课程资料中提取。",
        )}
      </p>
      {error && (
        <Feedback as="p" tone="error">
          {error}
        </Feedback>
      )}
      <footer>
        <button className="button" type="button" disabled={busy} onClick={back}>
          {t("Back", "返回")}
        </button>
        <button
          className="button primary"
          disabled={busy || (!course && !name.trim())}
        >
          {busy
            ? t("Saving…", "正在保存…")
            : course
              ? t("Save", "保存")
              : t("Create course", "创建课程")}
        </button>
      </footer>
    </form>
  );
}

function CourseDetails({
  course: c,
  open,
  showDates,
}: {
  course: CourseFolder;
  open: OpenCourse;
  showDates: () => void;
}) {
  const { t } = useLanguage(),
    locale = t("en-US", "zh-CN");
  const sync = c.sync;
  const lists: Record<string, string> = {
    pages: t("Pages", "页面"),
    quizzes: t("Quizzes", "测验"),
    files: t("Files", "文件"),
    modules: t("Modules", "模块"),
    assignments: t("Assignments", "作业"),
    announcements: t("Announcements", "通知"),
  };
  const origin = (source: CourseSource | null) => {
    if (!source) return null;
    const label = {
      record: t("Saved course information", "已保存的课程信息"),
      syllabus: t("Syllabus", "课程大纲"),
      course_material: t("Course materials", "课程资料"),
      code: t("Course code", "课程编号"),
      name: t("Course name", "课程名称"),
      conflict: t(
        "Conflicting entries · review needed",
        "多条信息不一致，请核对",
      ),
    }[source.kind];
    if (!source.material_id) return <small>{label}</small>;
    return (
      <button className="text-action" onClick={() => open(c, source)}>
        {label}
        {source.locator_kind === "pdf_page" &&
          " · " +
            t(
              "p. " + source.locator_index,
              "第 " + source.locator_index + " 页",
            )}
        <ChevronRight className="icon-inline" />
      </button>
    );
  };
  return (
    <dl>
      <dt>{t("Instructor", "授课教师")}</dt>
      <dd>
        {c.instructor || t("Not listed", "未提供")}
        {origin(c.instructor_source)}
      </dd>
      <dt>{t("Term", "学期")}</dt>
      <dd>
        {c.term || t("Unassigned", "未归类")}
        {origin(c.term_source)}
      </dd>
      <dt>{t("Meeting time", "上课时间")}</dt>
      <dd>
        {meeting(c, locale, t)}
        {c.slots.length > 0 ? (
          <button className="text-action" onClick={showDates}>
            {t("View class dates", "查看上课日期")}
            <ChevronRight className="icon-inline" />
          </button>
        ) : (
          c.weekly.map((w, index) => (
            <div key={index}>
              {c.weekly.length > 1 && weeklyTime(w, locale)}
              {origin(w.source)}
            </div>
          ))
        )}
      </dd>
      <dt>{c.linked ? "Canvas" : t("Source", "来源")}</dt>
      <dd>
        {syncText(c, t, locale)}
        {sync && (
          <small>
            {new Date(sync.time).toLocaleString(locale, {
              year: "numeric",
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </small>
        )}
        {!!sync?.lists.length && (
          <small>
            {t("Unavailable lists · ", "无法读取的目录 · ") +
              sync.lists.map((key) => lists[key] || key).join(", ")}
          </small>
        )}
        {!!sync?.attention && (
          <small>
            {t("Items to review · ", "待核对项目 · ")}
            {sync.attention}
          </small>
        )}
      </dd>
    </dl>
  );
}

export function CourseDialog({
  course,
  terms,
  open: openCourse,
  refresh,
  close,
}: Props) {
  const layer = useLayerClose(close);
  const open: Props["open"] = (course, source) => {
    void layer.finish(() => openCourse(course, source));
  };
  const { t } = useLanguage(),
    locale = t("en-US", "zh-CN");
  const navigate = useNavigate();
  const [step, setStep] = useState<"overview" | "dates" | "form">("overview");
  const [busy, setBusy] = useState(false);
  const edit = useRef<HTMLButtonElement>(null);
  const back = () => setStep("overview");
  useLayoutEffect(() => {
    if (step === "overview" && !layer.ref.current?.contains(document.activeElement))
      edit.current?.focus({ preventScroll: true });
  }, [step, layer.ref]);
  const titles = {
    overview: course
      ? t("Course details", "课程信息")
      : t("Add course", "添加课程"),
    form: course
      ? t("Edit course details", "更正课程信息")
      : t("Create manually", "手动创建课程"),
    dates: t("Class dates", "上课日期"),
  };
  const source = {
    syllabus: t("Syllabus", "课程大纲"),
    announcement: t("Announcement", "课程通知"),
    course_material: t("Course materials", "课程资料"),
    reviewed: t("Reviewed", "已核对"),
  };
  return (
    <StudyDialog ref={layer.ref} title={titles[step]} busy={busy} onClose={close}>
      {course && (
        <>
          <small>{course.code}</small>
          <FullName as="h3" compact name={course.name} />
        </>
      )}
      {step === "form" ? (
        <CourseForm
          busy={busy}
          setBusy={setBusy}
          course={course}
          terms={terms}
          open={open}
          refresh={(term) => void layer.finish(() => refresh(term))}
          back={back}
        />
      ) : !course ? (
        <div className="shelf-choices row-list">
          <button
            onClick={() => layer.finish(() => navigate("/settings#canvas"))}
          >
            <CloudDownload />
            {t("Import from Canvas", "从 Canvas 导入")}
            <ChevronRight className="icon-tool" />
          </button>
          <button ref={edit} onClick={() => setStep("form")}>
            <NotebookPen />
            {t("Create manually", "手动创建课程")}
            <ChevronRight className="icon-tool" />
          </button>
        </div>
      ) : step === "dates" ? (
        <>
          <ol tabIndex={0}>
            {course.slots.map((s, i) => (
              <li key={i}>
                <span>
                  {dated(s, locale)}
                  {s.previous_start && (
                    <small>
                      {t("Moved from ", "原定 ") +
                        dated({ start: s.previous_start, end: null }, locale)}
                    </small>
                  )}
                </span>
                {s.source === "reviewed" ? (
                  <small>{source[s.source]}</small>
                ) : (
                  <button
                    className="text-action"
                    onClick={() =>
                      open(course, {
                        material_id: s.source_id,
                        passage_id: null,
                      })
                    }
                  >
                    {source[s.source]}
                  </button>
                )}
              </li>
            ))}
          </ol>
          <footer>
            <button className="button" onClick={back}>
              {t("Back to details", "返回课程信息")}
            </button>
          </footer>
        </>
      ) : (
        <>
          <CourseDetails
            course={course}
            open={open}
            showDates={() => setStep("dates")}
          />
          <footer>
            <button ref={edit} className="button" onClick={() => setStep("form")}>
              {t("Edit", "更正信息")}
            </button>
            <button className="button primary" onClick={() => open(course)}>
              {t("Open materials", "进入课程资料")}
              <ArrowRight className="icon-tool" />
            </button>
          </footer>
        </>
      )}
    </StudyDialog>
  );
}
