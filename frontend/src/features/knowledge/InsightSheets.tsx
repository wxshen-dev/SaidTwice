import { dismiss } from "../../shared/ui/dismiss";
import { Feedback } from "../../shared/ui/design/Information";
import { Select, TextArea } from "../../shared/ui/design/Fields";
import { useState } from "react";
import { createPortal } from "react-dom";
import { StudyText, useLanguage } from "../../shared/ui/Language";
import { StudyDialog } from "../../shared/ui/StudyInputs";
import { Locator } from "../../shared/ui/Locator";
import {
  insights,
  type Analysis,
  type Review,
  type Citation,
} from "../../shared/api/insights";

type Sheet = { close: () => void };
export function SourceNotes({
  course,
  sources,
  close,
}: Sheet & { course: number; sources: Citation[] }) {
  const { t } = useLanguage();
  return createPortal(
    <StudyDialog
      kind="sheet"
      title={t("Original evidence", "原始依据")}
      onClose={close}
    >
      <ExcerptList course={course} sources={sources} />
    </StudyDialog>,
    document.body,
  );
}
export function ExcerptList({
  course,
  sources,
}: {
  course: number;
  sources: Citation[];
}) {
  const { t } = useLanguage();
  const moves = {
    explanation: t("Explanation or example", "讲解或示范"),
    question: t("Question", "提问或追问"),
    feedback: t("Possible feedback", "可能的反馈"),
    emphasis: t("Emphasis", "明确强调"),
    assessment: t("Assessment remark", "考核提示"),
    qualification: t("Limit or exception", "限制或例外"),
    unresolved: t("Missing context", "指代或上下文不明"),
  };
  const types = {
    class: t("Class · speaker unconfirmed", "课堂 · 发言人未核实"),
    reading: t("Reading", "读物"),
    assignment: t("Assignment instructions", "作业说明"),
    rubric: t("Rubric", "评分标准"),
    syllabus: t("Syllabus", "课程大纲"),
    assessment: t("Assessment instructions", "考核说明"),
    sample: t("Past paper", "历史样卷"),
    other: t("Material", "课程资料"),
  };
  return (
    <div className="insight-sources">
      {sources.map((s, i) => (
        <section key={i}>
          <strong>{types[s.kind]}</strong>
          {s.teaching_roles?.length ? (
            <small>
              {" · "}
              {t("Map interpretation", "地图解读")} ·{" "}
              {s.teaching_roles.map((key) => moves[key]).join(" · ")}
            </small>
          ) : null}
          <p>
            {s.title} ·{" "}
            {s.locator_kind === "rubric" ? (
              t("Criterion ", "评分项 ") + s.locator_index
            ) : (
              <Locator kind={s.locator_kind} index={s.locator_index} />
            )}
          </p>
          <blockquote>{s.quote}</blockquote>
          {!s.current ? (
            <small>{t("Archived source", "原始资料已失效")}</small>
          ) : (
            <>
              {s.id && (
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={`/materials?material=${s.material}&passage=${s.id}&locator=${s.locator_index}`}
                >
                  {t("In Materials", "查看上下文")} ↗
                </a>
              )}
              {s.kind !== "rubric" && (
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={
                    `/api/courses/${course}/materials/${s.material}/original` +
                    (s.locator_kind === "pdf_page"
                      ? "#page=" + s.locator_index
                      : "")
                  }
                >
                  {t("Open original", "打开原件")} ↗
                </a>
              )}
            </>
          )}
        </section>
      ))}
    </div>
  );
}
export function PersonalReview({
  course,
  id,
  detail,
  close,
  saved,
}: Sheet & {
  course: number;
  id: number;
  detail: Review;
  saved: (r: Review) => void;
}) {
  const { t } = useLanguage();
  const [decision, choose] = useState(detail.decision);
  const [note, edit] = useState(detail.note);
  const [busy, wait] = useState(false);
  const [error, fail] = useState(false);
  async function save(layer: HTMLDialogElement | null) {
    fail(false);
    wait(true);
    try {
      const review = await insights.save(course, id, { decision, note });
      await dismiss(layer, () => saved(review));
    } catch {
      fail(true);
      wait(false);
    }
  }
  return createPortal(
    <StudyDialog
      kind="sheet"
      title={t("Review interpretation", "补充或纠正")}
      busy={busy}
      onClose={close}
    >
      <form
        className="insight-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save(e.currentTarget.closest("dialog"));
        }}
      >
        <label>
          {t("My view", "我的判断")}
          <Select
            value={decision}
            onChange={(e) => choose(e.target.value as Review["decision"])}
          >
            <option value="open">{t("Still checking", "待核对")}</option>
            <option value="useful">{t("Useful", "有帮助")}</option>
            <option value="disputed">{t("I disagree", "有异议")}</option>
          </Select>
        </label>
        <label>
          {t("My note", "我的补充")}
          <TextArea
            value={note}
            maxLength={1500}
            rows={5}
            onChange={(e) => edit(e.target.value)}
          />
        </label>
        <small>
          {t(
            "Saved locally with this topic. Your note stays separate from the original evidence.",
            "仅保存在这门课的本地记录里，与原文分开。",
          )}
        </small>
        {error && (
          <Feedback as="p" tone="error">
            {t("Not saved. Try again.", "未保存，请重试。")}
          </Feedback>
        )}
        <button className="button primary" disabled={busy}>
          {busy ? t("Saving…", "保存中…") : t("Save review", "保存")}
        </button>
      </form>
    </StudyDialog>,
    document.body,
  );
}
export function Changes({
  previous,
  current,
  close,
}: Sheet & { previous: Analysis; current: Analysis }) {
  const { t } = useLanguage();
  return createPortal(
    <StudyDialog
      kind="sheet"
      title={t("What changed", "查看变化")}
      onClose={close}
    >
      <div className="insight-sources">
        {[previous, current].map((version, i) => (
          <section key={i}>
            <strong>{i ? t("Current", "当前") : t("Previous", "上次")}</strong>
            {[
              version.title,
              version.expectation,
              version.check,
              version.limit,
            ].map((pair, j) => (
              <p key={j}>
                <StudyText {...pair} />
              </p>
            ))}
          </section>
        ))}
      </div>
    </StudyDialog>,
    document.body,
  );
}
