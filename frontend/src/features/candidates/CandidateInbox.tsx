import { usePageTurn } from "../../shared/ui/usePageTurn";
import { Pager } from "../../shared/ui/design/Reading";
import { Badge, Feedback } from "../../shared/ui/design/Information";
import { useConfirmation } from "../../shared/ui/design/Confirmation";
import { Input, Select, TextArea } from "../../shared/ui/design/Fields";
import { useLanguage } from "../../shared/ui/Language";
import { useEffect, useState, type FormEvent } from "react";
import {
  api,
  type CandidateChange,
  type Course,
  type Graph,
  type InferenceStatus,
} from "../../shared/api";

type Proposal = Record<string, string | number | null>;
const defaults: Record<CandidateChange["kind"], Proposal> = {
  concept: { title: "", summary: "", group_id: null },
  relation: {
    source_id: 0,
    target_id: 0,
    relation_type: "leads_to",
    label: "",
  },
  signal: {
    concept_id: 0,
    claim_text: "",
    claim_kind: "student_note",
    speaker: null,
    source_note: null,
    signal_type: "lecture_emphasis",
    title: "",
    rationale: "",
    evidence_level: "E0",
  },
};
const value = (proposal: Proposal, key: string) => String(proposal[key] ?? "");

export function CandidateInbox({
  course,
  graph,
  onReviewed,
}: {
  course: Course;
  graph: Graph | null;
  onReviewed: () => void;
}) {
  const { t } = useLanguage();
  const ask = useConfirmation();

  const [items, setItems] = useState<CandidateChange[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const pageTurn = usePageTurn(offset);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [sourceConceptId, setSourceConceptId] = useState("");
  const [kind, setKind] = useState<CandidateChange["kind"]>("concept");
  const [draft, setDraft] = useState<Proposal>({ ...defaults.concept });
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [inference, setInference] = useState<InferenceStatus | null>(null);
  const [provider, setProvider] = useState<"codex_cli" | "claude_cli">(
    "codex_cli",
  );
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const selected = items.find((item) => item.id === selectedId) ?? null;
  const sourceNode = graph?.nodes.find(
    (node) => String(node.id) === sourceConceptId,
  );

  useEffect(() => {
    let live = true;
    api
      .candidates(course.id, "pending", offset)
      .then((page) => {
        if (!live) return;
        setItems(page.items);
        setTotal(page.total);
        setSelectedId((current) =>
          page.items.some((item) => item.id === current)
            ? current
            : (page.items[0]?.id ?? null),
        );
      })
      .catch((issue) => live && setError((issue as Error).message));
    return () => {
      live = false;
    };
  }, [course.id, offset, revision]);
  useEffect(() => {
    api
      .inferenceStatus()
      .then(setInference)
      .catch(() => setInference(null));
  }, []);
  useEffect(() => {
    if (selected && !creating) {
      setKind(selected.kind);
      setDraft({ ...selected.proposal });
    }
  }, [selected?.id, creating]);

  function change(key: string, next: string | number | null) {
    setDraft((current) => ({ ...current, [key]: next }));
  }
  function startCreate() {
    setCreating(true);
    setSelectedId(null);
    setKind("concept");
    const first = graph?.nodes[0]?.id;
    setSourceConceptId(first ? String(first) : "");
    setDraft({ ...defaults.concept });
    setError("");
    setNotice("");
  }
  function select(item: CandidateChange) {
    setCreating(false);
    setSelectedId(item.id);
    setKind(item.kind);
    setDraft({ ...item.proposal });
    setError("");
    setNotice("");
  }
  function changeKind(next: CandidateChange["kind"]) {
    setKind(next);
    setDraft({
      ...defaults[next],
      ...(next === "signal"
        ? { concept_id: Number(sourceConceptId) || 0 }
        : next === "relation"
          ? { source_id: Number(sourceConceptId) || 0 }
          : {}),
    });
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (creating) {
        if (!sourceNode)
          throw new Error("Choose a source-linked concept first.");
        const result = await api.createCandidate(course.id, {
          passage_id: sourceNode.source_passage_id,
          kind,
          proposal: draft,
        });
        setCreating(false);
        setSelectedId(result.id);
        setNotice(
          t(
            "Candidate queued. The course model is unchanged until acceptance.",
            "已加入待审列表，采纳后才会更新课程。",
          ),
        );
      } else if (selected) {
        await api.updateCandidate(course.id, selected.id, draft);
        setNotice(
          t(
            "Candidate edits saved. Review before accepting.",
            "修改已保存，采纳前请核对。",
          ),
        );
      }
      setRevision((current) => current + 1);
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function review(action: "accept" | "reject") {
    if (!selected) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      // Persist any unsaved edits before the review transition.
      await api.updateCandidate(course.id, selected.id, draft);
      await (action === "accept"
        ? api.acceptCandidate(course.id, selected.id)
        : api.rejectCandidate(course.id, selected.id));
      setNotice(
        action === "accept"
          ? "Candidate accepted and course model updated."
          : "Candidate rejected; course model unchanged.",
      );
      setSelectedId(null);
      setRevision((current) => current + 1);
      onReviewed();
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function suggest() {
    if (!sourceNode || !inference?.cloud_llm_enabled) return;
    const service =
      provider === "codex_cli"
        ? "Codex CLI (OpenAI)"
        : "Claude Code (Anthropic)";
    if (
      !(await ask({
        title: t("Authorize one request?", "授权本次请求？"),
        action: t("Authorize once", "仅授权一次"),
        message: t(
          "Analyze this source passage with " +
            service +
            "? Its text may be sent to your cloud account and consume quota. Suggestions still require review.",
          "使用 " +
            service +
            " 分析这段原文？原文可能发送至你的云端账号并消耗额度。建议仍需手动审核。",
        ),
      }))
    )
      return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const detail = await api.concept(course.id, sourceNode.id);
      const result = await api.suggestConcepts(
        course.id,
        detail.material_id,
        sourceNode.source_passage_id,
        provider,
      );
      setNotice(
        `${result.items.length} source-based concept candidate(s) queued for human review.`,
      );
      setCreating(false);
      setRevision((current) => current + 1);
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!graph?.nodes.length && !items.length && !error && !notice) return null;
  return (
    <section className="panel lens-panel candidate-inbox">
      <header>
        <h2>{t("After-class inbox", "课后复核")}</h2>
        {total > 0 && (
          <Badge tone="attention" className="lens-badge">
            {total} {t("pending", "待审")}
          </Badge>
        )}
        {creating ? (
          <button
            className="button"
            disabled={busy}
            onClick={() => setCreating(false)}
          >
            {t("Cancel", "取消")}
          </button>
        ) : (
          <button
            className="button"
            onClick={startCreate}
            disabled={!graph?.nodes.length}
          >
            {t("Draft from source", "从资料提取")}
          </button>
        )}
      </header>
      <div className="candidate-body">
        {items.length > 0 && (
          <div key={offset} className={"candidate-list row-list " + pageTurn}>
            {items.map((item) => (
              <button
                key={item.id}
                aria-pressed={item.id === selectedId}
                onClick={() => select(item)}
              >
                <span className="indicator-label">
                  {item.kind} ·{" "}
                  {value(item.proposal, "title") ||
                    value(item.proposal, "label") ||
                    `#${item.id}`}
                </span>
                <small className="indicator-meta">
                  {item.material_title} · {item.locator_kind}{" "}
                  {item.locator_index}
                </small>
              </button>
            ))}
          </div>
        )}
        {(creating || selected) && (
          <form
            className="candidate-form"
            onSubmit={(event) => void save(event)}
          >
            {!creating && <h3>{t("Review suggestion", "复核建议")}</h3>}
            {creating ? (
              <>
                <label>
                  {t("Source concept", "来源概念")}
                  <Select
                    value={sourceConceptId}
                    onChange={(event) => setSourceConceptId(event.target.value)}
                    required
                  >
                    <option value="">{t("Choose concept", "选择概念")}</option>
                    {graph?.nodes.map((node) => (
                      <option key={node.id} value={node.id}>
                        {node.title}
                      </option>
                    ))}
                  </Select>
                </label>
                <label>
                  {t("Change type", "修改类型")}
                  <Select
                    value={kind}
                    onChange={(event) =>
                      changeKind(event.target.value as CandidateChange["kind"])
                    }
                  >
                    <option value="concept">{t("Concept", "概念")}</option>
                    <option value="relation">
                      {t("Directed relation", "有向关联")}
                    </option>
                    <option value="signal">
                      {t("Course evidence signal", "课程证据线索")}
                    </option>
                  </Select>
                </label>
                {inference?.cloud_llm_enabled ? (
                  <div className="candidate-inference">
                    <label>
                      {t("Text analysis provider", "文本分析工具")}
                      <Select
                        value={provider}
                        onChange={(event) =>
                          setProvider(
                            event.target.value as "codex_cli" | "claude_cli",
                          )
                        }
                      >
                        <option
                          value="codex_cli"
                          disabled={!inference.codex_cli_found}
                        >
                          {t("Codex official CLI", "Codex 官方 CLI")}
                        </option>
                        <option
                          value="claude_cli"
                          disabled={!inference.claude_cli_found}
                        >
                          {t("Claude official CLI", "Claude 官方 CLI")}
                        </option>
                      </Select>
                    </label>
                    <button
                      className="button"
                      type="button"
                      onClick={() => void suggest()}
                      disabled={
                        busy ||
                        !sourceNode ||
                        (provider === "codex_cli"
                          ? !inference.codex_cli_found
                          : !inference.claude_cli_found)
                      }
                    >
                      {t(
                        "Suggest concepts from this passage",
                        "从这段话提取概念",
                      )}
                    </button>
                    <small>
                      {t(
                        "The CLI may use cloud quota. Review before accepting.",
                        "可能消耗云端额度，采纳前请复核。",
                      )}
                    </small>
                  </div>
                ) : (
                  <p className="candidate-inference-note">
                    {t("AI suggestions off", "AI 建议已关闭")}
                  </p>
                )}
              </>
            ) : (
              <div className="candidate-source">
                <b>{t("Source passage", "来源原文")}</b>
                <p>{selected?.source_text}</p>
                <a
                  href={`/api/courses/${course.id}/materials/${selected?.material_id}/original`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t("Open original ↗", "打开原文 ↗")}
                </a>
              </div>
            )}
            {kind === "concept" && (
              <>
                <label>
                  {t("Concept title", "概念名称")}
                  <Input
                    required
                    maxLength={240}
                    value={value(draft, "title")}
                    onChange={(event) => change("title", event.target.value)}
                  />
                </label>
                <label>
                  {t("Explanation", "解释")}
                  <TextArea
                    required
                    rows={3}
                    maxLength={5000}
                    value={value(draft, "summary")}
                    onChange={(event) => change("summary", event.target.value)}
                  />
                </label>
                <label>
                  {t("Group", "分组")}
                  <Select
                    value={value(draft, "group_id")}
                    onChange={(event) =>
                      change(
                        "group_id",
                        event.target.value ? Number(event.target.value) : null,
                      )
                    }
                  >
                    <option value="">{t("Unsorted", "未分组")}</option>
                    {graph?.groups.map((group) => (
                      <option key={group.id} value={group.id}>
                        {group.title}
                      </option>
                    ))}
                  </Select>
                </label>
              </>
            )}
            {kind === "relation" && (
              <>
                <label>
                  {t("From concept", "起点")}
                  <Select
                    required
                    value={value(draft, "source_id")}
                    onChange={(event) =>
                      change("source_id", Number(event.target.value))
                    }
                  >
                    <option value="0">{t("Choose concept", "选择概念")}</option>
                    {graph?.nodes.map((node) => (
                      <option key={node.id} value={node.id}>
                        {node.title}
                      </option>
                    ))}
                  </Select>
                </label>
                <label>
                  {t("To concept", "终点")}
                  <Select
                    required
                    value={value(draft, "target_id")}
                    onChange={(event) =>
                      change("target_id", Number(event.target.value))
                    }
                  >
                    <option value="0">{t("Choose concept", "选择概念")}</option>
                    {graph?.nodes.map((node) => (
                      <option key={node.id} value={node.id}>
                        {node.title}
                      </option>
                    ))}
                  </Select>
                </label>
                <label>
                  {t("Relation type", "关联类型")}
                  <Select
                    value={value(draft, "relation_type")}
                    onChange={(event) =>
                      change("relation_type", event.target.value)
                    }
                  >
                    <option value="leads_to">{t("Leads to", "指向")}</option>
                    <option value="prerequisite">
                      {t("Prerequisite", "前提")}
                    </option>
                    <option value="supports">{t("Supports", "支持")}</option>
                    <option value="contrasts">{t("Contrasts", "对比")}</option>
                    <option value="applies_to">
                      {t("Applies to", "适用于")}
                    </option>
                  </Select>
                </label>
                <label>
                  {t("Relation label", "关系说明")}
                  <Input
                    maxLength={160}
                    value={value(draft, "label")}
                    onChange={(event) => change("label", event.target.value)}
                  />
                </label>
              </>
            )}
            {kind === "signal" && (
              <>
                <label>
                  {t("Concept", "概念")}
                  <Select
                    required
                    value={value(draft, "concept_id")}
                    onChange={(event) =>
                      change("concept_id", Number(event.target.value))
                    }
                  >
                    <option value="0">{t("Choose concept", "选择概念")}</option>
                    {graph?.nodes.map((node) => (
                      <option key={node.id} value={node.id}>
                        {node.title}
                      </option>
                    ))}
                  </Select>
                </label>
                <label>
                  {t("Claim kind", "陈述类型")}
                  <Select
                    value={value(draft, "claim_kind")}
                    onChange={(event) =>
                      change("claim_kind", event.target.value)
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
                      {t("Rubric, unverified", "评分标准，待核实")}
                    </option>
                    <option value="reference_analysis">
                      {t("Reference analysis", "参考分析")}
                    </option>
                  </Select>
                </label>
                <label>
                  {t("Claim", "陈述")}
                  <TextArea
                    required
                    rows={3}
                    maxLength={5000}
                    value={value(draft, "claim_text")}
                    onChange={(event) =>
                      change("claim_text", event.target.value)
                    }
                  />
                </label>
                <label>
                  {t("Signal title", "标题")}
                  <Input
                    required
                    maxLength={240}
                    value={value(draft, "title")}
                    onChange={(event) => change("title", event.target.value)}
                  />
                </label>
                <label>
                  {t("Interpretation", "解读")}
                  <TextArea
                    required
                    rows={3}
                    maxLength={5000}
                    value={value(draft, "rationale")}
                    onChange={(event) =>
                      change("rationale", event.target.value)
                    }
                  />
                </label>
                <label>
                  {t("Signal type", "重点类型")}
                  <Select
                    value={value(draft, "signal_type")}
                    onChange={(event) =>
                      change("signal_type", event.target.value)
                    }
                  >
                    <option value="lecture_emphasis">
                      {t("Lecture emphasis", "课堂强调")}
                    </option>
                    <option value="exam_related">
                      {t("Exam related", "考试相关")}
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
                    value={value(draft, "evidence_level")}
                    onChange={(event) =>
                      change("evidence_level", event.target.value)
                    }
                  >
                    <option value="E0">E0</option>
                    <option value="E1">E1</option>
                    <option value="E2">E2</option>
                    <option value="E3">E3</option>
                  </Select>
                </label>
              </>
            )}
            <div className="candidate-actions">
              <button className="button primary" disabled={busy}>
                {creating
                  ? t("Queue candidate", "加入待审")
                  : t("Save edits", "保存修改")}
              </button>
              {selected && (
                <>
                  <button
                    className="button"
                    type="button"
                    onClick={() => void review("accept")}
                    disabled={busy}
                  >
                    {t("Accept into course", "采纳并加入课程")}
                  </button>
                  <button
                    className="button"
                    type="button"
                    onClick={() => void review("reject")}
                    disabled={busy}
                  >
                    {t("Reject", "拒绝")}
                  </button>
                </>
              )}
            </div>
          </form>
        )}
        {total > 50 && (
          <Pager
            className="lens-pagination"
            offset={offset}
            total={total}
            limit={50}
            onMove={setOffset}
          />
        )}
        {error && (
          <Feedback tone="error" className="form-error">
            {error}
          </Feedback>
        )}
        {notice && <Feedback className="notice">{notice}</Feedback>}
      </div>
    </section>
  );
}
