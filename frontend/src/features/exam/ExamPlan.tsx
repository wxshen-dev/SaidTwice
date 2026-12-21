import { EmptyState, Feedback } from "../../shared/ui/design/Information";
import { Tabs } from "../../shared/ui/design/Tabs";
import { SearchField, Select } from "../../shared/ui/design/Fields";
import { useMapText } from "../../shared/ui/MapLanguage";
import { useLanguage } from "../../shared/ui/Language";
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router";
import {
  api,
  type Course,
  type Exam,
  type ExamInput,
  type ExamTopic,
  type ExamTopicInput,
  type ExamTopicRevision,
  type GraphRoute,
  type PlanItem,
  type StudyPlan,
} from "../../shared/api";
import { Heading, CourseNeeded } from "../learning/components";
import { ExamSettingsPanel } from "./ExamSettingsPanel";
import { ExamTopicEditor } from "./ExamTopicEditor";
import { StudyPlanPanel } from "./StudyPlanPanel";
import { MockExamPanel } from "./MockExamPanel";
import "./exam.css";

type Filter = "Exam signals" | "Lecture emphasis" | "Unassessed" | "All";

export function ExamPlan({ course }: { course: Course | null }) {
  const { t } = useLanguage();
  const { label: mapLabel, prose, texts } = useMapText();

  const location = useLocation();
  const deepLink = new URLSearchParams(location.search);
  const requestedExamId = Number(deepLink.get("assessment")) || null;
  const requestedConceptId = Number(deepLink.get("concept")) || null;
  const [exams, setExams] = useState<Exam[]>([]);
  const [examTotal, setExamTotal] = useState(0);
  const [examId, setExamId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [topics, setTopics] = useState<ExamTopic[]>([]);
  const [topicTotal, setTopicTotal] = useState(0);
  const [topicId, setTopicId] = useState<number | null>(null);
  const [revisions, setRevisions] = useState<ExamTopicRevision[]>([]);
  const [plan, setPlan] = useState<StudyPlan | null>(null);
  const [planStale, setPlanStale] = useState(false);
  const [budget, setBudget] = useState(180);
  const [routes, setRoutes] = useState<GraphRoute[]>([]);
  const [filter, setFilter] = useState<Filter>("Exam signals");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const exam = exams.find((item) => item.id === examId) ?? null;
  const topic = topics.find((item) => item.concept_id === topicId) ?? null;

  useEffect(() => {
    setExams([]);
    setExamId(null);
    setTopics([]);
    setTopicId(null);
    setPlan(null);
    setRoutes([]);
    if (!course) return;
    let live = true;
    setError("");
    void api
      .exams(course.id)
      .then((page) => {
        if (!live) return;
        setExams(page.items);
        setExamTotal(page.total);
        setExamId(
          page.items.find((item) => item.id === requestedExamId)?.id ??
            page.items[0]?.id ??
            null,
        );
      })
      .catch((issue) => live && setError((issue as Error).message));
    void api
      .graph(course.id)
      .then((graph) => live && setRoutes(graph.routes))
      .catch((issue) => live && setError((issue as Error).message));
    return () => {
      live = false;
    };
  }, [course?.id, requestedExamId]);

  useEffect(() => {
    setTopics([]);
    setTopicId(null);
    setPlan(null);
    setPlanStale(false);
    if (!examId) return;
    let live = true;
    void api
      .examTopics(examId)
      .then((page) => {
        if (!live) return;
        setTopics(page.items);
        setTopicTotal(page.total);
        if (
          requestedConceptId &&
          page.items.some((item) => item.concept_id === requestedConceptId)
        ) {
          setTopicId(requestedConceptId);
          setFilter("All");
        }
      })
      .catch((issue) => live && setError((issue as Error).message));
    void api
      .activePlan(examId)
      .then((value) => {
        if (!live) return;
        setPlan(value);
        if (value) setBudget(value.budget_minutes);
      })
      .catch((issue) => live && setError((issue as Error).message));
    return () => {
      live = false;
    };
  }, [examId, requestedConceptId]);

  useEffect(() => {
    setRevisions([]);
    if (!examId || !topicId) return;
    let live = true;
    void api
      .examTopicRevisions(examId, topicId)
      .then((items) => live && setRevisions(items))
      .catch((issue) => live && setError((issue as Error).message));
    return () => {
      live = false;
    };
  }, [examId, topicId]);

  useEffect(() => {
    if (topicId) {
      document.querySelector(".exam-topic-editor")?.scrollIntoView({
        block: "start",
      });
    }
  }, [topicId]);

  const shown = useMemo(
    () =>
      topics.filter((item) => {
        if (
          search &&
          !(item.title + " " + mapLabel(item.title))
            .toLowerCase()
            .includes(search.toLowerCase())
        )
          return false;
        if (filter === "Exam signals") return item.evidence_level === "E3";
        if (filter === "Lecture emphasis") return item.evidence_level === "E2";
        return true;
      }),
    [topics, filter, search, texts, mapLabel],
  );

  async function saveExam(input: ExamInput) {
    if (!course) return;
    setBusy(true);
    setError("");
    try {
      const saved =
        exam && !creating
          ? await api.updateExam(
              course.id,
              exam.id,
              exam.origin === "canvas_quiz"
                ? {
                    format_note: input.format_note,
                    allowed_aids: input.allowed_aids,
                    scope_note: input.scope_note,
                    rules_source: input.rules_source,
                  }
                : input,
            )
          : await api.createExam(course.id, input);
      setExams((current) =>
        exam && !creating
          ? current.map((item) => (item.id === saved.id ? saved : item))
          : [...current, saved],
      );
      if (!exam || creating) setExamTotal((total) => total + 1);
      setExamId(saved.id);
      setCreating(false);
      setNotice(t("Assessment saved.", "考核已保存。"));
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function saveTopic(value: ExamTopicInput) {
    if (!exam || !topic) return;
    setBusy(true);
    setError("");
    try {
      const saved = await api.updateExamTopic(exam.id, topic.concept_id, value);
      setTopics((current) =>
        current.map((item) =>
          item.concept_id === saved.concept_id ? saved : item,
        ),
      );
      setRevisions(await api.examTopicRevisions(exam.id, topic.concept_id));
      setPlanStale(!!plan);
      setNotice(
        t(
          "Saved. Regenerate the plan to apply changes.",
          "已保存，重新生成计划后生效。",
        ),
      );
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function generatePlan() {
    if (!exam) return;
    setBusy(true);
    setError("");
    try {
      setPlan(await api.generatePlan(exam.id, budget));
      setPlanStale(false);
      setNotice(t("Plan ready.", "已生成计划。"));
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function setPlanItem(item: PlanItem, status: PlanItem["status"]) {
    if (!exam) return;
    setBusy(true);
    setError("");
    try {
      await api.updatePlanItem(item.id, status);
      setPlan(await api.activePlan(exam.id));
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function moreTopics() {
    if (!exam) return;
    setBusy(true);
    try {
      const page = await api.examTopics(exam.id, topics.length);
      setTopics((current) => [...current, ...page.items]);
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function moreExams() {
    if (!course) return;
    try {
      const page = await api.exams(course.id, exams.length);
      setExams((current) => [...current, ...page.items]);
    } catch (issue) {
      setError((issue as Error).message);
    }
  }

  return (
    <>
      <Heading
        course={course}
        title={t("Scope & plan", "范围与计划")}
        action={
          course &&
          !creating && (
            <div className="exam-entry-actions">
              <Link
                className="button"
                to={"/exam?assessment=" + (examId ?? "")}
              >
                {t("Exam Prep", "考试准备")}
              </Link>
              <Link className="button" to="/exam/application">
                {t("Application practice", "灵活应用")}
              </Link>
              <button className="button primary" onClick={() => setCreating(true)}>
                {t("Add assessment", "添加考核")}
              </button>
            </div>
          )
        }
      />
      {!course ? (
        <CourseNeeded />
      ) : (
        <>
          {error && (
            <Feedback tone="error" className="error-banner">
              {error}
              <button className="button compact" onClick={() => setError("")}>
                {t("Dismiss", "关闭")}
              </button>
            </Feedback>
          )}
          {notice && (
            <Feedback className="learning-notice">
              {notice}
            </Feedback>
          )}
          {topics.some((item) => item.provenance === "reference_fixture") && (
            <Feedback className="exam-fixture-note" tone="warning">
              {t(
                "Imported map · Verify exam scope against course instructions.",
                "导入地图 · 请按课程要求核对考试范围。",
              )}
            </Feedback>
          )}
          {creating && (
            <ExamSettingsPanel
              exam={null}
              busy={busy}
              onSave={saveExam}
              onCancel={() => setCreating(false)}
            />
          )}
          {!exam && !creating ? (
            <section className="panel exam-welcome">
              <h2>{t("No assessments yet", "暂无考核")}</h2>
              <Link to="/materials?view=week">
                {t("This week’s materials", "本周资料")}
              </Link>
            </section>
          ) : (
            exam && (
              <div className="exam-layout">
                <div className="exam-main">
                  <section className="panel exam-priorities">
                    <div className="exam-panel-title">
                      <h3>{t("Assessment priorities", "考核重点")}</h3>
                      <span>
                        {topicTotal} {t("concepts", "个概念")}
                      </span>
                    </div>
                    <div className="exam-controls">
                      <Select
                        aria-label={t("Assessment", "考核")}
                        value={exam.id}
                        onChange={(event) =>
                          setExamId(Number(event.target.value))
                        }
                      >
                        {exams.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.origin === "canvas_quiz" ? "Canvas · " : ""}
                            {item.title}
                          </option>
                        ))}
                      </Select>
                      <SearchField
                        aria-label={t("Search exam topics", "搜索考点")}
                        placeholder={t("Find a concept…", "搜索概念…")}
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                      />
                    </div>
                    {examTotal > exams.length && (
                      <button className="button" onClick={() => void moreExams()}>
                        {t("Load more assessments", "加载更多考核")}
                      </button>
                    )}
                    <Tabs
                      className="exam-tabs"
                      role="group"
                      aria-label={t("Filter concepts", "筛选概念")}
                    >
                      {(
                        [
                          ["Exam signals", t("Exam signals", "考试线索")],
                          [
                            "Lecture emphasis",
                            t("Lecture emphasis", "课堂重点"),
                          ],
                          ["Unassessed", t("Unassessed", "未评估")],
                          ["All", t("All", "全部")],
                        ] as const
                      ).map(([value, label]) => (
                        <button
                          key={value}
                          aria-pressed={filter === value}

                          onClick={() => setFilter(value)}
                        >
                          {label}
                        </button>
                      ))}
                    </Tabs>
                    <div className="exam-table-wrap" key={exam.id + filter}>
                      {shown.length > 0 && (
                        <table>
                          <thead>
                            <tr>
                              <th>{t("Concept / source", "概念与来源")}</th>
                              <th>{t("Evidence", "证据")}</th>
                              <th>{t("Importance", "重要性")}</th>
                              <th>{t("Mastery", "掌握度")}</th>
                              <th>{t("Next", "下一步")}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {shown.map((item) => (
                              <tr
                                key={item.concept_id}
                                className={
                                  topicId === item.concept_id ? "selected" : ""
                                }
                              >
                                <td>
                                  <button
                                    className="exam-concept"
                                    onClick={() => setTopicId(item.concept_id)}
                                  >
                                    {mapLabel(item.title)}
                                  </button>
                                  <small>{item.source_title}</small>
                                  <small>
                                    {t("Scope:", "范围")}{" "}
                                    {t(
                                      item.scope,
                                      {
                                        unknown: "未知",
                                        in: "范围内",
                                        out: "范围外",
                                      }[item.scope],
                                    )}
                                  </small>
                                </td>
                                <td className="exam-evidence">
                                  <span
                                    className="topic-label"
                                    aria-hidden="true"
                                  >
                                    {t("Evidence", "证据")}
                                  </span>
                                  {item.evidence_level}
                                </td>
                                <td>
                                  <span
                                    className="topic-label"
                                    aria-hidden="true"
                                  >
                                    {t("Importance", "重要性")}
                                  </span>
                                  {t(
                                    item.importance,
                                    {
                                      unknown: "未知",
                                      low: "低",
                                      medium: "中",
                                      high: "高",
                                    }[item.importance],
                                  )}
                                </td>
                                <td>
                                  <span
                                    className="topic-label"
                                    aria-hidden="true"
                                  >
                                    {t("Mastery", "掌握度")}
                                  </span>
                                  {t("Not assessed", "未评估")}
                                </td>
                                <td>
                                  <Link
                                    to={`/knowledge/recall?concept=${item.concept_id}`}
                                  >
                                    {t("Study", "复习")}
                                  </Link>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                      {!shown.length && (
                        <EmptyState as="div" variant="inline" className="empty-state">
                          {topicTotal ? (
                            t("No matching concepts", "没有匹配的概念")
                          ) : (
                            <Link to="/knowledge">
                              {t("Open Knowledge", "打开知识地图")}
                            </Link>
                          )}
                        </EmptyState>
                      )}
                    </div>
                    {topicTotal > topics.length && (
                      <button className="button" onClick={() => void moreTopics()} disabled={busy}>
                        {t("Load more concepts (", "加载更多概念（")}
                        {topics.length} of {topicTotal})
                      </button>
                    )}
                    {topics.length < topicTotal && (
                      <p className="source-note">
                        {t(
                          "Filters apply to loaded concepts only.",
                          "仅筛选已载入的概念。",
                        )}
                      </p>
                    )}
                    {topic && (
                      <ExamTopicEditor
                        topic={topic}
                        courseId={course.id}
                        revisions={revisions}
                        busy={busy}
                        onSave={saveTopic}
                      />
                    )}
                  </section>
                  {routes.length > 0 && (
                    <section className="panel exam-routes">
                      <h3>{t("Reasoning routes", "推理路线")}</h3>
                      {routes.map((route) => (
                        <div className="exam-route" key={route.id}>
                          <span className="exam-route-number">
                            {route.position}
                          </span>
                          <div>
                            <strong>{prose(route.title)}</strong>
                            <small>
                              {route.steps.length} {t("steps", "步")}
                              {route.provenance === "reference_fixture" &&
                                t(
                                  " · Unverified reference",
                                  " · 未核实的参考内容",
                                )}
                            </small>
                          </div>
                          <Link to={`/knowledge?route=${route.id}`}>
                            {t("Open route", "打开路线")}
                          </Link>
                        </div>
                      ))}
                    </section>
                  )}
                  <MockExamPanel key={exam.id} exam={exam} />
                </div>
                <div className="exam-side">
                  <StudyPlanPanel
                    plan={plan}
                    budget={budget}
                    onBudget={setBudget}
                    onGenerate={generatePlan}
                    onStatus={setPlanItem}
                    busy={busy}
                  />
                  {planStale && (
                    <Feedback className="learning-notice">
                      {t(
                        "Topic decisions changed. Regenerate your plan.",
                        "考核重点已更改，请重新生成计划。",
                      )}
                    </Feedback>
                  )}
                  <ExamSettingsPanel
                    exam={exam}
                    busy={busy}
                    onSave={saveExam}
                  />
                </div>
              </div>
            )
          )}
        </>
      )}
    </>
  );
}
