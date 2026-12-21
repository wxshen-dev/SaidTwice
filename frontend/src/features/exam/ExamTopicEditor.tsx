import { StudyDialog } from "../../shared/ui/StudyInputs";
import { Select, TextArea } from "../../shared/ui/design/Fields";
import { useMapText } from "../../shared/ui/MapLanguage";
import { useLanguage } from "../../shared/ui/Language";
import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import type {
  ExamTopic,
  ExamTopicInput,
  ExamTopicRevision,
} from "../../shared/api";

export function ExamTopicEditor({
  topic,
  courseId,
  revisions,
  busy,
  onSave,
}: {
  topic: ExamTopic;
  courseId: number;
  revisions: ExamTopicRevision[];
  busy: boolean;
  onSave: (value: ExamTopicInput) => Promise<void>;
}) {
  const { t } = useLanguage();
  const { label } = useMapText();

  const [scope, setScope] = useState<ExamTopic["scope"]>(topic.scope);
  const [historyOpen, showHistory] = useState(false);
  const [importance, setImportance] = useState<ExamTopic["importance"]>(
    topic.importance,
  );
  const [reason, setReason] = useState(topic.rationale ?? "");
  const [sourceId, setSourceId] = useState(
    topic.source_passage_id ? String(topic.source_passage_id) : "",
  );
  useEffect(() => {
    setScope(topic.scope);
    setImportance(topic.importance);
    setReason(topic.rationale ?? "");
    setSourceId(topic.source_passage_id ? String(topic.source_passage_id) : "");
  }, [topic]);
  function submit(event: FormEvent) {
    event.preventDefault();
    void onSave({
      scope,
      importance,
      reason: reason.trim(),
      source_passage_id: sourceId ? Number(sourceId) : null,
    });
  }
  return (
    <section
      className="exam-topic-editor"
      aria-label={t("Exam decision for ", "考点设置 · ") + label(topic.title)}
    >
      <h3>{label(topic.title)}</h3>
      <p>
        <b>{t("Course source:", "课程来源")}</b> {topic.source_title} ·{" "}
        {topic.locator_kind === "pdf_page" ? "page" : "paragraph"}{" "}
        {topic.locator_index}
      </p>
      <div className="exam-actions">
        <a
          href={`/api/courses/${courseId}/materials/${topic.material_id}/original`}
          target="_blank"
          rel="noreferrer"
        >
          {t("Open source ↗", "打开来源 ↗")}
        </a>
        <Link to={`/knowledge/recall?concept=${topic.concept_id}`}>
          {t("Study concept →", "复习概念 →")}
        </Link>
      </div>
      <p className="source-note">
        {t("Evidence", "证据")} · {topic.evidence_level}
      </p>
      <form onSubmit={submit}>
        <div className="exam-editor-fields">
          <label>
            {t("Exam scope", "考试范围")}
            <Select
              value={scope}
              onChange={(event) =>
                setScope(event.target.value as ExamTopic["scope"])
              }
            >
              <option value="unknown">{t("Unknown", "未知")}</option>
              <option value="in">{t("In scope", "范围内")}</option>
              <option value="out">{t("Explicitly out", "明确排除")}</option>
            </Select>
          </label>
          <label>
            {t("Importance", "重要性")}
            <Select
              value={importance}
              onChange={(event) =>
                setImportance(event.target.value as ExamTopic["importance"])
              }
            >
              <option value="unknown">{t("Unknown", "未知")}</option>
              <option value="low">{t("Low", "低")}</option>
              <option value="medium">{t("Medium", "中")}</option>
              <option value="high">{t("High", "高")}</option>
            </Select>
          </label>
        </div>
        <label>
          {t("Reason for this decision", "决定理由")}
          <TextArea
            required
            rows={2}
            maxLength={4000}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder={t(
              "Course requirement or your rationale",
              "课程要求或你的判断依据",
            )}
          />
        </label>
        <label>
          {t("Supporting passage", "支持原文")}
          <Select
            value={sourceId}
            onChange={(event) => setSourceId(event.target.value)}
          >
            <option value="">{t("No passage attached", "未关联原文")}</option>
            <option value={topic.concept_source_passage_id}>
              {topic.provenance === "reference_fixture"
                ? t("Unverified reference ·", "未核实参考 ·")
                : ""}
              {topic.source_title} · {topic.locator_kind} {topic.locator_index}
            </option>
          </Select>
        </label>
        <button className="button primary" disabled={busy || !reason.trim()}>
          {busy
            ? t("Saving…", "保存中…")
            : t("Save scope and importance", "保存范围与重要性")}
        </button>
      </form>
      {revisions.length > 0 && (
        <>
          <button
            type="button"
            className="text-action"
            aria-haspopup="dialog"
            onClick={() => showHistory(true)}
          >
            {t("Decision history (", "历史决定（")}
            {revisions.length})
          </button>
          {historyOpen && (
            <StudyDialog
              kind="sheet"
              title={t("Decision history", "历史决定")}
              onClose={() => showHistory(false)}
            >
              <ol>
                {revisions.map((revision) => (
                  <li key={revision.id}>
                    {new Date(revision.created_at).toLocaleString()}:{" "}
                    {revision.old_scope} → {revision.new_scope};{" "}
                    {revision.old_importance} → {revision.new_importance}.{" "}
                    {revision.reason}
                  </li>
                ))}
              </ol>
            </StudyDialog>
          )}
        </>
      )}
    </section>
  );
}
