import { Input, TextArea } from "../../shared/ui/design/Fields";
import { useLanguage } from "../../shared/ui/Language";
import { useEffect, useState, type FormEvent } from "react";
import type { Exam, ExamInput } from "../../shared/api";

function inputDate(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export function ExamSettingsPanel({
  exam,
  onSave,
  onCancel,
  busy,
}: {
  exam: Exam | null;
  onSave: (input: ExamInput) => Promise<void>;
  onCancel?: () => void;
  busy: boolean;
}) {
  const { t } = useLanguage();

  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [format, setFormat] = useState("");
  const [aids, setAids] = useState("");
  const [scope, setScope] = useState("");
  const [source, setSource] = useState("");
  useEffect(() => {
    setTitle(exam?.title ?? "");
    setDate(inputDate(exam?.due_at ?? null));
    setFormat(exam?.format_note ?? "");
    setAids(exam?.allowed_aids ?? "");
    setScope(exam?.scope_note ?? "");
    setSource(exam?.rules_source ?? "");
  }, [
    exam?.id,
    exam?.title,
    exam?.due_at,
    exam?.format_note,
    exam?.allowed_aids,
    exam?.scope_note,
    exam?.rules_source,
  ]);
  function submit(event: FormEvent) {
    event.preventDefault();
    void onSave({
      title: title.trim(),
      due_at: date ? new Date(date).toISOString() : null,
      format_note: format.trim() || null,
      allowed_aids: aids.trim() || null,
      scope_note: scope.trim() || null,
      rules_source: source.trim() || null,
    });
  }
  return (
    <section className="panel exam-settings">
      <h3>
        {exam
          ? t("Exam settings", "考试设置")
          : t("Add an assessment", "新增考核")}
      </h3>
      <form onSubmit={submit}>
        <label>
          {t("Title", "标题")}
          <Input
            required
            disabled={exam?.origin === "canvas_quiz"}
            maxLength={240}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={t("e.g. Final exam", "例如期末考试")}
          />
        </label>
        <label>
          {t("Date and time", "日期和时间")}
          <Input
            type="datetime-local"
            disabled={exam?.origin === "canvas_quiz"}
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </label>
        <label>
          {t("Format", "考试形式")}
          <Input
            value={format}
            onChange={(event) => setFormat(event.target.value)}
            placeholder={t("Unknown until confirmed", "待确认")}
          />
        </label>
        <label>
          {t("Permitted aids", "允许使用的资料")}
          <Input
            value={aids}
            onChange={(event) => setAids(event.target.value)}
            placeholder={t("Unknown until confirmed", "待确认")}
          />
        </label>
        <label>
          {t("Scope note", "范围说明")}
          <TextArea
            rows={2}
            value={scope}
            onChange={(event) => setScope(event.target.value)}
            placeholder={t("Course instructions", "课程要求")}
          />
        </label>
        <label>
          {t("Rules source", "规则来源")}
          <TextArea
            rows={2}
            value={source}
            onChange={(event) => setSource(event.target.value)}
            placeholder={t(
              "Where did you verify these rules?",
              "从哪里确认了规则？",
            )}
          />
        </label>
        <div className="exam-actions">
          {onCancel && (
            <button className="button" type="button" onClick={onCancel}>
              {t("Cancel", "取消")}
            </button>
          )}
          <button className="button primary" disabled={busy || !title.trim()}>
            {busy
              ? t("Saving…", "保存中…")
              : exam
                ? t("Save settings", "保存设置")
                : t("Create assessment", "创建考核")}
          </button>
        </div>
      </form>
      {exam?.origin === "canvas_quiz" && (
        <p className="source-note">
          {t("Canvas title and date are read-only.", "Canvas 标题和日期只读。")}
          {exam.html_url && (
            <>
              {" "}
              <a href={exam.html_url} target="_blank" rel="noreferrer">
                {t("Open Canvas quiz ↗", "打开 Canvas 测验 ↗")}
              </a>
            </>
          )}
        </p>
      )}
      <p className="source-note">
        {t("Personal notes · unverified", "个人笔记 · 未核实")}
      </p>
    </section>
  );
}
