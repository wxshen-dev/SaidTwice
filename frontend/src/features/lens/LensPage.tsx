import { dismiss } from "../../shared/ui/dismiss";
import { usePageTurn } from "../../shared/ui/usePageTurn";
import { Pager } from "../../shared/ui/design/Reading";
import { StudyDialog } from "../../shared/ui/StudyInputs";
import {
  Badge,
  EmptyState,
  Feedback,
} from "../../shared/ui/design/Information";
import { Input, Select, TextArea } from "../../shared/ui/design/Fields";
import { PageHeading } from "../../shared/ui/PageHeading";
import { useMapText } from "../../shared/ui/MapLanguage";
import { useLanguage } from "../../shared/ui/Language";
import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import {
  api,
  type Course,
  type EvidenceRecord,
  type Graph,
  type LensPage as LensData,
  type ProfessorSignal,
} from "../../shared/api";
import { CandidateInbox } from "../candidates/CandidateInbox";
import { SignalEvidenceEditor } from "./SignalEvidenceEditor";
import "./lens.css";

const signalLabel: Record<ProfessorSignal["signal_type"], string> = {
  exam_related: "Exam-related signal",
  lecture_emphasis: "Lecture emphasis",
  reading_based: "Reading-based",
  reasoning_pattern: "Reasoning pattern",
  answer_expectation: "Answer expectation",
};
const claimLabel: Record<EvidenceRecord["claim_kind"], string> = {
  rubric: "Course rubric",
  instructor_statement: "Instructor statement",
  source_excerpt: "Source excerpt",
  reference_analysis: "Reference-derived analysis",
  student_note: "Student note",
};

export function LensPage({ course }: { course: Course | null }) {
  const { t } = useLanguage();
  const { label, prose } = useMapText();

  const [data, setData] = useState<LensData | null>(null);
  const [graph, setGraph] = useState<Graph | null>(null);
  const [level, setLevel] = useState("");
  const [offset, setOffset] = useState(0);
  const pageTurn = usePageTurn(offset);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [conceptId, setConceptId] = useState("");
  const [claimText, setClaimText] = useState("");
  const [claimKind, setClaimKind] =
    useState<EvidenceRecord["claim_kind"]>("student_note");
  const [speaker, setSpeaker] = useState("");
  const [sourceNote, setSourceNote] = useState("");
  const [signalType, setSignalType] =
    useState<ProfessorSignal["signal_type"]>("lecture_emphasis");
  const [title, setTitle] = useState("");
  const [rationale, setRationale] = useState("");
  const [evidenceLevel, setEvidenceLevel] =
    useState<ProfessorSignal["evidence_level"]>("E0");
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!course) {
      setData(null);
      setGraph(null);
      return;
    }
    let live = true;
    setError("");
    Promise.all([api.lens(course.id, level, offset), api.graph(course.id)])
      .then(([lens, model]) => {
        if (!live) return;
        setData(lens);
        setGraph(model);
        setSelectedId((current) =>
          lens.items.some((item) => item.id === current)
            ? current
            : (lens.items[0]?.id ?? null),
        );
        setConceptId((current) =>
          model.nodes.some((node) => String(node.id) === current)
            ? current
            : String(model.nodes[0]?.id ?? ""),
        );
      })
      .catch((issue) => live && setError((issue as Error).message));
    return () => {
      live = false;
    };
  }, [course?.id, level, offset, revision]);

  const selected = data?.items.find((item) => item.id === selectedId) ?? null;
  const expectations =
    data?.items.filter((item) => item.signal_type === "answer_expectation") ??
    [];
  const reference = graph?.nodes.some(
    (node) => node.provenance === "reference_fixture",
  );

  async function saveSignal(event: FormEvent) {
    event.preventDefault();
    if (!course || !conceptId || busy) return;
    const layer = event.currentTarget.closest("dialog");
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api.createSignalWithEvidence(course.id, {
        concept_id: Number(conceptId),
        claim_text: claimText.trim(),
        claim_kind: claimKind,
        speaker: speaker.trim() || undefined,
        source_note: sourceNote.trim() || undefined,
        signal_type: signalType,
        title: title.trim(),
        rationale: rationale.trim(),
        evidence_level: evidenceLevel,
      });
      await dismiss(layer, () => setAdding(false));
      setOffset(0);
      setLevel("");
      setSelectedId(result.id);
      setClaimText("");
      setTitle("");
      setRationale("");
      setSourceNote("");
      setSpeaker("");
      setNotice(
        t(
          "Signal saved with an unverified source record. Review the original before marking it verified.",
          "已保存重点，标记为已核实前请查看原文。",
        ),
      );
      setRevision((value) => value + 1);
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeading
        course={course}
        title={t("Course evidence", "课程证据")}
        action={
          <Link to="/lens">{t("Back to Office Hours", "返回课程答疑")}</Link>
        }
      />
      {!course ? (
        <EmptyState className="panel learning-empty">
          <h2>{t("Choose a course first", "请先选择课程")}</h2>
          <Link to="/courses">{t("Open Courses", "打开课程")}</Link>
        </EmptyState>
      ) : (
        <>
          {reference && (
            <div className="notice lens-reference">
              {t(
                "Imported map · Lecture claims and exam signals unverified",
                "导入地图 · 课堂陈述及考试重点待核实",
              )}
            </div>
          )}
          {error && !adding && (
            <Feedback tone="error" className="error-banner">
              {error}
              <button
                className="button"
                onClick={() => setRevision((value) => value + 1)}
              >
                {t("Retry", "重试")}
              </button>
            </Feedback>
          )}
          {notice && <Feedback className="notice">{notice}</Feedback>}
          {graph && !graph.nodes.length && data && !data.total ? (
            <>
              <EmptyState className="panel learning-empty">
                <h2>
                  {t(
                    "No teaching priorities identified yet",
                    "暂无已识别的教学重点",
                  )}
                </h2>
                <Link className="button" to="/knowledge">
                  {t("Open Knowledge", "打开知识地图")}
                </Link>
              </EmptyState>
              <CandidateInbox
                course={course}
                graph={graph}
                onReviewed={() => setRevision((v) => v + 1)}
              />
            </>
          ) : (
            graph &&
            data && (
              <>
                {data.counts.E1 || data.counts.E2 || data.counts.E3 ? (
                  <div
                    className="lens-stats"
                    aria-label={t("Evidence level counts", "各级证据数量")}
                  >
                    <div>
                      <small>
                        {t("Exam-related signals (E3)", "考试相关（E3）")}
                      </small>
                      <strong>{data?.counts.E3 ?? "—"}</strong>
                    </div>
                    <div>
                      <small>
                        {t("Lecture emphasis (E2)", "课堂强调（E2）")}
                      </small>
                      <strong>{data?.counts.E2 ?? "—"}</strong>
                    </div>
                    <div>
                      <small>{t("Reading-based (E1)", "阅读材料（E1）")}</small>
                      <strong>{data?.counts.E1 ?? "—"}</strong>
                    </div>
                  </div>
                ) : null}
                <div className="lens-grid">
                  <div className="lens-column">
                    <section className="panel lens-panel">
                      <header>
                        <h2>{t("Reasoning routes", "推理路线")}</h2>
                        {reference && (
                          <Badge tone="source" className="lens-badge">
                            {t("Imported analysis", "导入分析")}
                          </Badge>
                        )}
                      </header>
                      {graph?.routes.length ? (
                        <div className="lens-route-list">
                          {graph.routes.slice(0, 3).map((route, index) => (
                            <div key={route.id}>
                              <b>{String(index + 1).padStart(2, "0")}</b>
                              <span>
                                <Link to={"/knowledge?route=" + route.id}>
                                  <strong>{prose(route.title)}</strong>
                                </Link>
                                {route.question &&
                                  route.question.trim() !==
                                    route.title.trim() && (
                                    <small>{prose(route.question)}</small>
                                  )}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <EmptyState
                          as="div"
                          variant="inline"
                          className="empty-state"
                        >
                          <Link to="/knowledge">
                            {t("Open Knowledge", "打开知识地图")}
                          </Link>
                        </EmptyState>
                      )}
                    </section>
                    {expectations.length > 0 && (
                      <section className="panel lens-panel">
                        <header>
                          <h2>{t("Answer expectations", "作答要求")}</h2>
                          <Badge tone="source" className="lens-badge">
                            {reference
                              ? t("Practice hypothesis", "练习假设")
                              : t(
                                  "Source-linked interpretation",
                                  "基于原文的解读",
                                )}
                          </Badge>
                        </header>
                        <div className="lens-route-list">
                          {expectations.map((signal, index) => (
                            <button
                              key={signal.id}
                              className="lens-expectation"
                              onClick={() => setSelectedId(signal.id)}
                            >
                              <b>{String.fromCharCode(65 + index)}</b>
                              <span>
                                <strong>{signal.title}</strong>
                                <small>{signal.rationale}</small>
                              </span>
                            </button>
                          ))}
                        </div>
                      </section>
                    )}
                    {(level || data.total > 0) && (
                      <section className="panel lens-panel lens-register">
                        <header>
                          <h2>{t("Evidence register", "证据记录")}</h2>
                          <div className="lens-register-tools">
                            {data.total > 0 && <span>{data.total}</span>}
                            <Select
                              aria-label={t(
                                "Filter evidence register",
                                "筛选证据",
                              )}
                              value={level}
                              onChange={(event) => {
                                setLevel(event.target.value);
                                setOffset(0);
                              }}
                            >
                              <option value="">
                                {t("All signals", "全部重点")}
                              </option>
                              <option value="E3">
                                {t("E3 only", "仅 E3")}
                              </option>
                              <option value="E2">
                                {t("E2 only", "仅 E2")}
                              </option>
                              <option value="E1">
                                {t("E1 only", "仅 E1")}
                              </option>
                              <option value="E0">
                                {t("E0 only", "仅 E0")}
                              </option>
                            </Select>
                          </div>
                        </header>
                        {data.items.length > 0 && (
                          <div className="lens-table-wrap">
                            <table>
                              <thead>
                                <tr>
                                  <th>{t("Signal", "重点")}</th>
                                  <th>{t("Concept", "概念")}</th>
                                  <th>
                                    {t("Source / rationale", "来源与理由")}
                                  </th>
                                </tr>
                              </thead>
                              <tbody key={offset} className={pageTurn}>
                                {data?.items.map((item) => (
                                  <tr
                                    key={item.id}
                                    className={
                                      item.id === selectedId ? "selected" : ""
                                    }
                                    onClick={() => setSelectedId(item.id)}
                                  >
                                    <td>{item.evidence_level}</td>
                                    <td>
                                      <button
                                        onClick={() => setSelectedId(item.id)}
                                      >
                                        {label(item.concept_title)}
                                      </button>
                                    </td>
                                    <td>
                                      {item.evidence.source_note ||
                                        item.evidence.material_title}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                        {!data?.items.length && (
                          <EmptyState
                            as="div"
                            variant="inline"
                            className="empty-state"
                          >
                            {level
                              ? t("No matching signals", "没有匹配的重点")
                              : t("No evidence yet", "暂无证据")}
                          </EmptyState>
                        )}
                        {(data?.total ?? 0) > 100 && (
                          <Pager
                            className="lens-pagination"
                            offset={offset}
                            total={data?.total ?? 0}
                            limit={100}
                            onMove={setOffset}
                          />
                        )}
                      </section>
                    )}
                  </div>
                  <div className="lens-column">
                    {selected && (
                      <section className="panel lens-panel lens-inspector">
                        <div className="lens-inspector-body" key={selected.id}>
                          <div className="eyebrow">
                            {selected.evidence_level} ·{" "}
                            {signalLabel[selected.signal_type]}
                          </div>
                          <h2>{selected.title}</h2>
                          <div className="lens-claim">
                            <b>
                              {claimLabel[selected.evidence.claim_kind]} ·{" "}
                              {selected.evidence.verification}
                            </b>
                            <p>{selected.evidence.claim_text}</p>
                          </div>
                          <div className="eyebrow">
                            {t("ORIGINAL SOURCE ANCHOR", "原文位置")}
                          </div>
                          <p>
                            {selected.evidence.material_title} ·{" "}
                            {selected.evidence.locator_kind}{" "}
                            {selected.evidence.locator_index}
                          </p>
                          {selected.evidence.source_note && (
                            <p>{selected.evidence.source_note}</p>
                          )}
                          <div className="eyebrow">
                            {t("INTERPRETATION", "解读")}
                          </div>
                          <p>{selected.rationale}</p>
                          {!selected.evidence.source_current && (
                            <div className="notice">
                              {t(
                                "This evidence refers to an older material version.",
                                "该证据对应旧版资料。",
                              )}
                            </div>
                          )}
                          <div className="lens-inspector-actions">
                            <Link
                              className="button primary"
                              to={`/knowledge/recall?concept=${selected.concept_id}`}
                            >
                              {t("Open concept", "打开概念")}
                            </Link>
                            <a
                              href={`/api/courses/${course.id}/materials/${selected.evidence.material_id}/original`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {t("Open original ↗", "打开原文 ↗")}
                            </a>
                          </div>
                        </div>
                        <SignalEvidenceEditor
                          course={course}
                          signal={selected}
                          onSaved={() => setRevision((value) => value + 1)}
                        />
                      </section>
                    )}
                    <CandidateInbox
                      course={course}
                      graph={graph}
                      onReviewed={() => setRevision((value) => value + 1)}
                    />
                    <button
                      className="button"
                      aria-haspopup="dialog"
                      onClick={() => {
                        setError("");
                        setAdding(true);
                      }}
                    >
                      {t("Add a source-backed signal", "添加有出处的重点")}
                    </button>
                    {adding && (
                      <StudyDialog
                        kind="sheet"
                        title={t(
                          "Add a source-backed signal",
                          "添加有出处的重点",
                        )}
                        onClose={() => setAdding(false)}
                        busy={busy}
                      >
                        <div className="lens-add">
                          <p>
                            {t(
                              "New claims are unverified until reviewed.",
                              "新陈述须核对原文后才能标记为已核实。",
                            )}
                          </p>
                          <form onSubmit={(event) => void saveSignal(event)}>
                            <label>
                              {t("Concept", "概念")}
                              <Select
                                value={conceptId}
                                required
                                onChange={(event) =>
                                  setConceptId(event.target.value)
                                }
                              >
                                <option value="">
                                  {t("Choose a concept", "选择概念")}
                                </option>
                                {graph?.nodes.map((node) => (
                                  <option key={node.id} value={node.id}>
                                    {label(node.title)}
                                  </option>
                                ))}
                              </Select>
                            </label>
                            <label>
                              {t("Claim type", "陈述类型")}
                              <Select
                                value={claimKind}
                                onChange={(event) =>
                                  setClaimKind(
                                    event.target
                                      .value as EvidenceRecord["claim_kind"],
                                  )
                                }
                              >
                                <option value="student_note">
                                  {t("Student note", "学生笔记")}
                                </option>
                                <option value="source_excerpt">
                                  {t("Source excerpt", "原文节选")}
                                </option>
                                <option value="instructor_statement">
                                  {t(
                                    "Instructor statement, unverified",
                                    "教授陈述，待核实",
                                  )}
                                </option>
                                <option value="rubric">
                                  {t(
                                    "Course rubric, unverified",
                                    "课程评分标准，待核实",
                                  )}
                                </option>
                                <option value="reference_analysis">
                                  {t("Reference analysis", "参考分析")}
                                </option>
                              </Select>
                            </label>
                            {claimKind === "instructor_statement" && (
                              <label>
                                {t("Speaker", "说话人")}
                                <Input
                                  value={speaker}
                                  maxLength={160}
                                  onChange={(event) =>
                                    setSpeaker(event.target.value)
                                  }
                                  placeholder={t(
                                    "As identified in the original source",
                                    "仅依据原始记录填写",
                                  )}
                                />
                              </label>
                            )}
                            <label>
                              {t("Claim or excerpt", "陈述或节选")}
                              <TextArea
                                required
                                rows={3}
                                maxLength={5000}
                                value={claimText}
                                onChange={(event) =>
                                  setClaimText(event.target.value)
                                }
                              />
                            </label>
                            <label>
                              {t("Source note", "出处说明")}
                              <Input
                                maxLength={400}
                                value={sourceNote}
                                onChange={(event) =>
                                  setSourceNote(event.target.value)
                                }
                                placeholder={t(
                                  "Optional locator detail, not a fabricated citation",
                                  "可选，按实际位置填写",
                                )}
                              />
                            </label>
                            <label>
                              {t("Signal type", "重点类型")}
                              <Select
                                value={signalType}
                                onChange={(event) =>
                                  setSignalType(
                                    event.target
                                      .value as ProfessorSignal["signal_type"],
                                  )
                                }
                              >
                                <option value="lecture_emphasis">
                                  {t("Lecture emphasis", "课堂强调")}
                                </option>
                                <option value="exam_related">
                                  {t("Exam-related", "考试相关")}
                                </option>
                                <option value="reading_based">
                                  {t("Reading-based", "阅读材料")}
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
                                value={evidenceLevel}
                                onChange={(event) =>
                                  setEvidenceLevel(
                                    event.target
                                      .value as ProfessorSignal["evidence_level"],
                                  )
                                }
                              >
                                <option value="E0">
                                  {t("E0 · not rated", "E0 · 未定级")}
                                </option>
                                <option value="E1">
                                  {t("E1 · reading", "E1 · 阅读")}
                                </option>
                                <option value="E2">
                                  {t("E2 · lecture emphasis", "E2 · 课堂强调")}
                                </option>
                                <option value="E3">
                                  {t("E3 · exam-related", "E3 · 考试相关")}
                                </option>
                              </Select>
                            </label>
                            <label>
                              {t("Signal title", "标题")}
                              <Input
                                required
                                maxLength={240}
                                value={title}
                                onChange={(event) =>
                                  setTitle(event.target.value)
                                }
                              />
                            </label>
                            <label>
                              {t("Why it matters", "重要性")}
                              <TextArea
                                required
                                rows={3}
                                maxLength={5000}
                                value={rationale}
                                onChange={(event) =>
                                  setRationale(event.target.value)
                                }
                              />
                            </label>
                            <button
                              className="button primary"
                              disabled={busy || !graph?.nodes.length}
                            >
                              {t("Save source-backed signal", "保存重点")}
                            </button>
                          </form>
                          {error && <Feedback tone="error">{error}</Feedback>}
                        </div>
                      </StudyDialog>
                    )}
                  </div>
                </div>
              </>
            )
          )}
        </>
      )}
    </>
  );
}
