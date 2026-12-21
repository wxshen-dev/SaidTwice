import { StudyDialog } from "../../shared/ui/StudyInputs";
import { Feedback } from "../../shared/ui/design/Information";
import { Input, Select, TextArea } from "../../shared/ui/design/Fields";
import { useLanguage } from "../../shared/ui/Language";
import { useEffect, useState, type FormEvent } from "react";
import {
  api,
  type Course,
  type EvidenceRecord,
  type ProfessorSignal,
} from "../../shared/api";

export function SignalEvidenceEditor({
  course,
  signal,
  onSaved,
}: {
  course: Course;
  signal: ProfessorSignal;
  onSaved: () => void;
}) {
  const { t } = useLanguage();

  const [claim, setClaim] = useState(signal.evidence.claim_text);
  const [claimKind, setClaimKind] = useState<EvidenceRecord["claim_kind"]>(
    signal.evidence.claim_kind,
  );
  const [speaker, setSpeaker] = useState(signal.evidence.speaker ?? "");
  const [note, setNote] = useState(signal.evidence.source_note ?? "");
  const [verification, setVerification] = useState<
    EvidenceRecord["verification"]
  >(signal.evidence.verification);
  const [checked, setChecked] = useState(false);
  const [title, setTitle] = useState(signal.title);
  const [rationale, setRationale] = useState(signal.rationale);
  const [signalType, setSignalType] = useState<ProfessorSignal["signal_type"]>(
    signal.signal_type,
  );
  const [level, setLevel] = useState<ProfessorSignal["evidence_level"]>(
    signal.evidence_level,
  );
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const fixture =
    signal.evidence.material_title.startsWith("REFERENCE FIXTURE");
  useEffect(() => {
    setClaim(signal.evidence.claim_text);
    setClaimKind(signal.evidence.claim_kind);
    setSpeaker(signal.evidence.speaker ?? "");
    setNote(signal.evidence.source_note ?? "");
    setVerification(signal.evidence.verification);
    setChecked(false);
    setTitle(signal.title);
    setRationale(signal.rationale);
    setSignalType(signal.signal_type);
    setLevel(signal.evidence_level);
    setError("");
    setNotice("");
  }, [signal.id, signal.evidence.claim_text, signal.rationale]);
  async function saveEvidence(event: FormEvent) {
    event.preventDefault();
    if (verification === "verified" && !checked) {
      setError(
        t(
          "Open and check the original source before marking evidence verified.",
          "请先核实原文再标记。",
        ),
      );
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.updateEvidence(course.id, signal.evidence_id, {
        claim_text: claim.trim(),
        claim_kind: claimKind,
        speaker: speaker.trim() || null,
        source_note: note.trim() || null,
        verification,
      });
      setNotice(
        t("Evidence saved with its source link.", "已保存证据和出处。"),
      );
      onSaved();
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function saveSignal(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.updateSignal(course.id, signal.id, {
        title: title.trim(),
        rationale: rationale.trim(),
        signal_type: signalType,
        evidence_level: level,
      });
      setNotice(t("Signal interpretation saved.", "已保存解读。"));
      onSaved();
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const editorTitle = t("Edit evidence and interpretation", "编辑证据和解读");
  return (
    <>
      <button
        className="button compact"
        aria-haspopup="dialog"
        onClick={() => setEditing(true)}
      >
        {editorTitle}
      </button>
      {editing && (
        <StudyDialog
          kind="sheet"
          title={editorTitle}
          onClose={() => setEditing(false)}
          busy={busy}
        >
          <div className="lens-signal-editor">
            <form onSubmit={(event) => void saveEvidence(event)}>
              <h3>{t("Evidence record", "证据记录")}</h3>
              <label>
                {t("Claim type", "陈述类型")}
                <Select
                  value={claimKind}
                  onChange={(event) =>
                    setClaimKind(
                      event.target.value as EvidenceRecord["claim_kind"],
                    )
                  }
                >
                  <option value="rubric">{t("Rubric", "评分标准")}</option>
                  <option value="instructor_statement">
                    {t("Instructor statement", "教授陈述")}
                  </option>
                  <option value="source_excerpt">
                    {t("Source excerpt", "原文节选")}
                  </option>
                  <option value="reference_analysis">
                    {t("Reference analysis", "参考分析")}
                  </option>
                  <option value="student_note">
                    {t("Student note", "学生笔记")}
                  </option>
                </Select>
              </label>
              <label>
                {t("Claim or excerpt", "陈述或节选")}
                <TextArea
                  required
                  rows={4}
                  maxLength={5000}
                  value={claim}
                  onChange={(event) => setClaim(event.target.value)}
                />
              </label>
              <label>
                {t("Speaker, if identified", "说话人（如已确认）")}
                <Input
                  maxLength={160}
                  value={speaker}
                  onChange={(event) => setSpeaker(event.target.value)}
                />
              </label>
              <label>
                {t("Source note", "出处说明")}
                <Input
                  maxLength={400}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>
              <label>
                {t("Verification", "核实情况")}
                <Select
                  value={verification}
                  onChange={(event) =>
                    setVerification(
                      event.target.value as EvidenceRecord["verification"],
                    )
                  }
                >
                  <option value="unverified">
                    {t("Unverified", "未核实")}
                  </option>
                  <option value="conflicted">
                    {t("Conflicted", "存在冲突")}
                  </option>
                  <option value="verified" disabled={fixture}>
                    {t("Verified against original", "已核对原文")}
                  </option>
                </Select>
              </label>
              {verification === "verified" && (
                <label className="lens-check">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(event) => setChecked(event.target.checked)}
                  />{" "}
                  {t(
                    "I checked the original source and attribution.",
                    "已核对原始资料和归属。",
                  )}
                </label>
              )}
              {fixture && (
                <p>
                  {t(
                    "Reference fixture claims cannot be marked verified from the imported map alone.",
                    "仅凭导入地图不能确认陈述。",
                  )}
                </p>
              )}
              <button className="button primary" disabled={busy}>
                {t("Save evidence", "保存证据")}
              </button>
            </form>
            <form onSubmit={(event) => void saveSignal(event)}>
              <h3>{t("Interpretation", "解读")}</h3>
              <label>
                {t("Title", "标题")}
                <Input
                  required
                  maxLength={240}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </label>
              <label>
                {t("Rationale", "理由")}
                <TextArea
                  required
                  rows={4}
                  maxLength={5000}
                  value={rationale}
                  onChange={(event) => setRationale(event.target.value)}
                />
              </label>
              <label>
                {t("Signal type", "重点类型")}
                <Select
                  value={signalType}
                  onChange={(event) =>
                    setSignalType(
                      event.target.value as ProfessorSignal["signal_type"],
                    )
                  }
                >
                  <option value="exam_related">
                    {t("Exam related", "考试相关")}
                  </option>
                  <option value="lecture_emphasis">
                    {t("Lecture emphasis", "课堂强调")}
                  </option>
                  <option value="reading_based">
                    {t("Reading based", "阅读内容")}
                  </option>
                  <option value="reasoning_pattern">
                    {t("Reasoning pattern", "推理方式")}
                  </option>
                  <option value="answer_expectation">
                    {t("Answer expectation", "作答要求")}
                  </option>
                </Select>
              </label>
              <label>
                {t("Evidence level", "证据等级")}
                <Select
                  value={level}
                  onChange={(event) =>
                    setLevel(
                      event.target.value as ProfessorSignal["evidence_level"],
                    )
                  }
                >
                  <option value="E0">E0</option>
                  <option value="E1">E1</option>
                  <option value="E2">E2</option>
                  <option value="E3">E3</option>
                </Select>
              </label>
              <button className="button primary" disabled={busy}>
                {t("Save interpretation", "保存解读")}
              </button>
            </form>
            {error && (
              <Feedback tone="error" className="form-error">
                {error}
              </Feedback>
            )}
            {notice && <Feedback className="notice">{notice}</Feedback>}
          </div>
        </StudyDialog>
      )}
    </>
  );
}
