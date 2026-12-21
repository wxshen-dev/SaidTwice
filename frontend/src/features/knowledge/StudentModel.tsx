import { dismiss } from "../../shared/ui/dismiss";
import { LayerLink } from "../../shared/ui/design/LayerLink";
import { EmptyState, Feedback } from "../../shared/ui/design/Information";
import { SearchField, Select } from "../../shared/ui/design/Fields";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, NotebookTabs, Network, Quote } from "lucide-react";
import type { Course } from "../../shared/api";
import {
  student,
  type Preview,
  type Sources,
  type StudentData,
  type StudentFinding,
} from "../../shared/api/student";
import { FullName } from "../../shared/ui/FullName";
import { StudyText, useLanguage } from "../../shared/ui/Language";
import { StudyDialog } from "../../shared/ui/StudyInputs";
import "./student.css";

type MapActions = {
  onConcept: (id: number) => void;
  conceptName: (id: number) => string;
};
type Props = MapActions & {
  course: Course;
  open: boolean;
  show: (value: boolean) => void;
};
export function StudentModel({ course, open, show, ...map }: Props) {
  const { t } = useLanguage();
  const title = t("Student Model", "我的掌握情况");
  return (
    <>
      <button
        className="button student-trigger"
        aria-haspopup="dialog"
        onClick={() => show(true)}
      >
        <NotebookTabs aria-hidden />
        {title}
      </button>
      {open &&
        createPortal(
          <StudyDialog kind="sheet" title={title} onClose={() => show(false)}>
            <Notebook course={course} {...map} />
          </StudyDialog>,
          document.body,
        )}
    </>
  );
}

// The notebook is keyed by course, and each report by ticket. Reuse the same
// immutable evidence while the student switches between comments from one report.
function useLocalRead<T>(
  load: (signal: AbortSignal) => Promise<T>,
  enabled = true,
) {
  const { t } = useLanguage();
  const [data, save] = useState<T>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    if (!enabled || data || failed) return;
    const c = new AbortController();
    load(c.signal).then(
      (value) => {
        if (!c.signal.aborted) save(value);
      },
      () => {
        if (!c.signal.aborted) fail(true);
      },
    );
    return () => c.abort();
  }, [load, enabled, data, failed]);
  const pending = failed ? (
    <Feedback as="p" tone="error">
      {t("Could not read local records.", "无法读取本地记录。")}{" "}
      <button className="button" onClick={() => fail(false)}>{t("Retry", "重试")}</button>
    </Feedback>
  ) : (
    <Feedback as="p" tone="loading">{t("Loading…", "加载中…")}</Feedback>
  );
  return { data, save, pending };
}

function Notebook({ course, ...map }: MapActions & { course: Course }) {
  const { t } = useLanguage();
  const load = useCallback(
    (signal: AbortSignal) => student.overview(course.id, signal),
    [course.id],
  );
  const { data, save, pending } = useLocalRead(load);
  const [edit, editing] = useState(false);
  return (
    <div className="insight-book student-book">
      <div className="insight-tools">
        <FullName name={course.name} display={course.code || course.name} />
        {data?.review && (
          <button className="button" onClick={() => editing(!edit)}>
            {edit
              ? t("Back to review", "返回分析")
              : t("Update review", "更新分析")}
          </button>
        )}
      </div>
      {!data ? (
        pending
      ) : data.review && !edit ? (
        <Report
          key={data.review.ticket}
          course={course.id}
          review={data.review}
          {...map}
        />
      ) : data.items.length ? (
        <Picker
          course={course.id}
          data={data}
          saved={(d) => {
            save(d);
            editing(false);
          }}
        />
      ) : (
        <EmptyState variant="inline" className="insight-empty">
          <h3>{t("No submitted work yet", "还没有可分析的作答")}</h3>
          <p>
            {t(
              "Finish a practice check or a mock, or sync graded work from Canvas. Unchecked skills stay unknown.",
              "完成一次课后自查、模拟考试，或同步已批改的作业和考试。没有作答的能力会保留为待验证。",
            )}
          </p>
          <LayerLink className="button" to="/practice">
            {t("Open Practice", "去练习")}
          </LayerLink>
        </EmptyState>
      )}
    </div>
  );
}

function Report({
  course,
  review,
  onConcept,
  conceptName,
}: MapActions & {
  course: number;
  review: NonNullable<StudentData["review"]>;
}) {
  const { t, language } = useLanguage();
  const [index, pick] = useState(0);
  const [showEvidence, show] = useState(false);
  const load = useCallback(
    (signal: AbortSignal) => student.sources(course, review.ticket, signal),
    [course, review.ticket],
  );
  const evidence = useLocalRead(load, showEvidence);
  const findings = [...(review.corrections ?? []), ...review.skills];
  const active = findings[index];
  const grades = [
    t("Unverified", "未验证"),
    t("Identify", "识别"),
    t("Explain", "解释"),
    t("Apply", "应用"),
    t("Justify", "评价与论证"),
    t("Design", "设计与创造"),
  ];
  const state = {
    meets: t("Met in this task", "本次达到要求"),
    mixed: t("Inconsistent", "表现不稳定"),
    developing: t("Needs work", "需要巩固"),
    unknown: t("Unverified", "待验证"),
  };
  const name = (s: StudentFinding) => t(s.skill.en, s.skill.zh);
  const question = (s: StudentFinding) =>
    !s.status && s.part ? t(" · Q" + s.part, " · 第 " + s.part + " 题") : "";
  const caption = (s: StudentFinding) =>
    s.status ? state[s.status] : t("Grader feedback", "教授批注") + question(s);
  const concept = active.concept && conceptName(active.concept);
  return (
    <>
      <div className="insight-layout student-layout">
        <nav aria-label={t("Feedback and skills", "批注与能力")}>
          <div className="insight-index row-list">
            {findings.map((s, i) => (
              <button
                key={i}
                onClick={() => pick(i)}
                aria-pressed={i === index}
              >
                <strong>{name(s)}</strong>
                <small data-state={s.status ?? "feedback"}>{caption(s)}</small>
              </button>
            ))}
          </div>
          <Select
            className="insight-mobile"
            aria-label={t("Feedback or skill", "选择批注或能力")}
            value={index}
            onChange={(e) => pick(Number(e.target.value))}
          >
            {findings.map((s, i) => (
              <option key={i} value={i}>
                {i + 1}. {name(s).slice(0, 40)}
                {question(s)}
              </option>
            ))}
          </Select>
        </nav>
        <article className="insight-page" key={index}>
          <div
            className="student-mark"
            data-state={active.status ?? "feedback"}
          >
            {caption(active)}
          </div>
          <h3>
            <StudyText {...active.skill} />
          </h3>
          {active.status ? (
            <>
              <div className="student-depth">
                <strong>{t("Expected", "要求")}</strong>
                {active.target ? grades[active.target] : t("Unclear", "未明确")}
              </div>
              <p>
                <StudyText {...active.expectation} />
              </p>
              <div className="student-depth">
                <strong>{t("Demonstrated", "已展示")}</strong>
                {grades[active.shown]}
              </div>
            </>
          ) : (
            <div className="student-depth">
              <strong>
                {review.origin === "notes"
                  ? t("Feedback summary · Local notes", "批注要点 · 本地整理")
                  : t("Feedback summary · AI", "批注要点 · AI 整理")}
              </strong>
            </div>
          )}
          <p>
            <StudyText {...active.observation} />
          </p>
          <div className="student-depth">
            <ArrowRight className="icon-tool" />
            <strong>{t("Try next", "下一步")}</strong>
          </div>
          <p>
            <StudyText {...active.next_step} />
          </p>
          <div className="study-row">
            <button className="button" onClick={() => show(true)}>
              <Quote className="icon-inline" />
              {active.status
                ? t("Evidence", "查看依据") + " · " + active.refs.length
                : t("Original feedback", "查看原批注")}
            </button>
            {!!concept && (
              <button className="button" onClick={(e) => dismiss(e.currentTarget.closest("dialog"), () => onConcept(active.concept))}>
                <Network className="icon-inline" />
                {t("Find on map", "在地图查看")}
              </button>
            )}
          </div>
        </article>
      </div>
      <Feedback as="p">
        {new Date(review.created_at).toLocaleDateString(
          language === "zh" ? "zh-CN" : "en-US",
        )}{" "}
        · {review.origin === "notes" && t("Local notes · ", "本地整理 · ")}
        {review.changed
          ? t(
              "Records or course requirements changed. Update to compare again.",
              "资料或作答有变化，更新分析后再核对。",
            )
          : t(
              "Estimated from the selected work. Course grades are unchanged.",
              "仅根据所选作答估计掌握深度，不影响原成绩。",
            )}
      </Feedback>
      {showEvidence && (
        <StudyDialog kind="sheet"
          title={t("Evidence from this review", "本次分析依据")}
          onClose={() => show(false)}
        >
          <div className="student-scroll student-evidence" tabIndex={0}>
            {evidence.data ? (
              <Documents items={evidence.data} finding={active} />
            ) : (
              evidence.pending
            )}
          </div>
        </StudyDialog>
      )}
    </>
  );
}

function Picker({
  course,
  data,
  saved,
}: {
  course: number;
  data: StudentData;
  saved: (d: StudentData) => void;
}) {
  const { t } = useLanguage();
  const [keys, select] = useState(() =>
    data.items
      .filter((x) => data.review?.items.includes(x.key))
      .map((x) => x.key),
  );
  const [preview, setPreview] = useState<Preview>();
  const [filter, search] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const [approved, allow] = useState(false);
  async function proceed() {
    setBusy(true);
    fail("");
    allow(false);
    try {
      if (preview && approved)
        saved(await student.analyze(course, keys, preview.digest));
      else setPreview(await student.preview(course, keys));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const list = data.items.filter((x) =>
    x.title.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  return (
    <div className="student-picker">
      {preview ? (
        <>
          <h3>{t("Review before sending", "发送前核对")}</h3>
          <p>
            {t(
              "Includes the work below, teaching expectations and map. One OpenAI request via Codex CLI uses ChatGPT quota. No automatic retry.",
              "将发送以下作答记录、教授要求和图谱。通过本机 Codex CLI 调用 OpenAI 一次，使用 ChatGPT 额度，不自动重试。",
            )}
          </p>
          <div className="student-scroll" tabIndex={0}>
            <Documents items={preview.packet.records} />
          </div>
          <Payload preview={preview} />
          <label className="student-grant">
            <input
              type="checkbox"
              disabled={busy}
              checked={approved}
              onChange={(e) => allow(e.target.checked)}
            />
            {t(
              "I checked for identifying details and may share this work for learning review.",
              "我已检查个人信息，并确认允许将以上内容用于学习分析。",
            )}
          </label>
        </>
      ) : (
        <>
          <h3>{t("What have you demonstrated?", "哪些要求已经做到了？")}</h3>
          <p>
            {t(
              "Choose completed work to compare with course expectations. Preview stays on this device.",
              "选择已完成的作答，与课程要求对照。预览仅在本机进行。",
            )}
          </p>
          <div className="student-find">
            <SearchField
              value={filter}
              onChange={(e) => search(e.target.value)}
              aria-label={t("Find work", "搜索作答")}
              placeholder={t("Find work", "搜索作答")}
            />
            <span>{keys.length} / 20</span>
          </div>
          <div className="student-scroll">
            {list.map((x) => (
              <div key={x.key} className="student-choice list-row">
                <input
                  id={"sel-" + x.key}
                  type="checkbox"
                  checked={keys.includes(x.key)}
                  aria-label={x.title}
                  disabled={
                    busy || (!keys.includes(x.key) && keys.length >= 20)
                  }
                  onChange={(e) =>
                    select(
                      e.target.checked
                        ? [...keys, x.key]
                        : keys.filter((k) => k !== x.key),
                    )
                  }
                />
                <label
                  className="student-hit"
                  htmlFor={"sel-" + x.key}
                  aria-label={x.title}
                />
                <FullName
                  name={x.title}
                  display={
                    x.key === "practice"
                      ? t("Practice checks", "课后自查")
                      : x.key.startsWith("mock-")
                        ? t("Mock #", "模拟 #") +
                          x.key.slice(5) +
                          " · " +
                          x.title
                        : x.title.replaceAll("_", " ")
                  }
                />
                <span>
                  {x.key === "practice" ? x.revision : x.date?.slice(0, 10)}
                </span>
                <strong>
                  {x.score != null
                    ? x.score + (x.total != null ? " / " + x.total : "")
                    : ""}
                </strong>
              </div>
            ))}
            {!list.length && <p>{t("No matches.", "没有匹配的记录。")}</p>}
          </div>
          <p>
            {data.teacher === "missing"
              ? t(
                  "Use selected tasks as the standard.",
                  "以所选任务的要求为准。",
                )
              : data.teacher === "review"
                ? t(
                    "Professor Model may be outdated. Current task instructions take priority.",
                    "教授分析可能过期，以当前任务说明为准。",
                  )
                : t(
                    "Using the course Professor Model.",
                    "使用本课教授分析。",
                  )}{" "}
            · {data.concepts} {t("mapped concepts", "个知识点")}
          </p>
          <p>
            {t(
              "Includes available answers, points, text feedback and submitted PDF text. Handwriting and feedback attachments are excluded.",
              "含可读取的作答、得分、文字评语及提交的 PDF 正文。手写标注和批改附件不参与分析。",
            )}
          </p>
        </>
      )}
      <footer className="study-row">
        {preview && (
          <button
            className="button"
            disabled={busy}
            onClick={() => {
              setPreview(undefined);
              allow(false);
              fail("");
            }}
          >
            {t("Change selection", "重新选择")}
          </button>
        )}
        <button
          className="button primary"
          onClick={proceed}
          disabled={
            busy || !keys.length || (!!preview && (!approved || !data.enabled))
          }
        >
          {preview
            ? t("Authorize one review", "授权分析一次")
            : t("Preview locally", "本地预览")}
        </button>
        {busy && (
          <Feedback as="span">
            {preview
              ? t("Analyzing…", "分析中…")
              : t("Preparing…", "正在整理…")}
          </Feedback>
        )}
        {!data.enabled && (
          <span>{t("Study AI is off.", "学习 AI 已关闭。")}</span>
        )}
      </footer>
      {error && <Feedback as="p" tone="error">{error}</Feedback>}
    </div>
  );
}

function Payload({ preview }: { preview: Preview }) {
  const { t } = useLanguage();
  const [open, show] = useState(false);
  const label = t("Inspect exact data", "核对完整发送内容");
  return (
    <>
      <button className="text-action student-raw" onClick={() => show(true)}>
        {label}
      </button>
      {open && (
        <StudyDialog kind="sheet" title={label} onClose={() => show(false)}>
          <div className="student-scroll student-evidence" tabIndex={0}>
            <pre>{JSON.stringify(preview.packet, null, 2)}</pre>
          </div>
        </StudyDialog>
      )}
    </>
  );
}

function feedbackText(text: string, paragraph?: number) {
  if (paragraph == null) return text;
  return text.split(/\r\n?|\n/).map((line, i) =>
    i === paragraph ? (
      <mark key={i} ref={(el) => el?.scrollIntoView({ block: "nearest" })}>
        {line}
        {"\n"}
      </mark>
    ) : (
      line + "\n"
    ),
  );
}

function Documents({
  items,
  finding,
}: {
  items: Sources;
  finding?: StudentFinding;
}) {
  const { t } = useLanguage();
  const paragraph = finding && !finding.status ? finding.paragraph : undefined;
  const keys = finding?.refs ?? Object.keys(items).map(Number);
  return (
    <>
      {keys.map((key) => {
        const r = items[key];
        return (
          <section key={key}>
            <h4>
              <FullName name={r.title} display={r.title.replaceAll("_", " ")} />
              {r.part && (
                <span>{t("Item ", "第 ") + r.part + t("", " 题")}</span>
              )}
              {r.score != null && (
                <span>
                  {r.score +
                    (r.total != null ? " / " + r.total : t(" pts", " 分"))}
                </span>
              )}
            </h4>
            <small>
              {r.date?.slice(0, 10)} ·{" "}
              {r.kind === "canvas"
                ? "Canvas"
                : r.kind === "practice"
                  ? t("Practice", "课后自查")
                  : t("AI mock", "AI 模拟")}{" "}
              {r.attempt && " #" + r.attempt}{" "}
              {r.partial && t("Partial record", "部分记录")}
            </small>
            {r.kind === "practice" ? (
              <p>
                {r.task} · {r.mode} ·{" "}
                {r.unsure
                  ? t("Unsure", "不确定")
                  : r.correct
                    ? t("Correct", "正确")
                    : t("Incorrect", "错误")}{" "}
                {r.helped && t("With help", "用过提示")}
              </p>
            ) : (
              <>
                {r.feedback && (
                  <>
                    <h5>
                      {r.kind === "canvas"
                        ? t("Grader feedback", "批改意见")
                        : t("AI feedback", "AI 反馈")}
                    </h5>
                    <p>{feedbackText(r.feedback, paragraph)}</p>
                  </>
                )}
                {r.response != null && (
                  <>
                    <h5>{t("Your response", "你的作答")}</h5>
                    <p>
                      {r.response || t("No readable text", "没有可读取的文字")}
                    </p>
                  </>
                )}
                {r.prompt && (
                  <>
                    <h5>{t("Task", "任务要求")}</h5>
                    <p>{r.prompt}</p>
                  </>
                )}
              </>
            )}
          </section>
        );
      })}
    </>
  );
}
