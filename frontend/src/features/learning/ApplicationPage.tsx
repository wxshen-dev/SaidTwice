import { ProgressMeter } from "../../shared/ui/design/Reading";
import { EmptyState, Feedback } from "../../shared/ui/design/Information";
import { Select, TextArea } from "../../shared/ui/design/Fields";
import { useMapText } from "../../shared/ui/MapLanguage";
import { ClipboardCheck } from "lucide-react";
import { useLanguage } from "../../shared/ui/Language";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import {
  api,
  type Course,
  type PracticeQuestion,
  type PracticeResult,
  type PracticeResultSummary,
  type PracticeRoute,
} from "../../shared/api";
import { CourseNeeded, Heading, Locator } from "./components";
import { QuestionAuthor } from "./QuestionAuthor";
import "./practice.css";

function summary(result: PracticeResult): PracticeResultSummary {
  return {
    id: result.id,
    question_id: result.question_id,
    course_id: result.course_id,
    self_rating: result.self_rating,
    checked_count: result.checked_steps?.length ?? 0,
    reviewed_at: result.reviewed_at,
    created_at: result.created_at,
  };
}

export function ApplicationPage({ course }: { course: Course | null }) {
  const { t } = useLanguage();
  const { label, prose } = useMapText();

  const [params, setParams] = useSearchParams();
  const [loaded, setLoaded] = useState(false);
  const [routes, setRoutes] = useState<PracticeRoute[]>([]);
  const [questions, setQuestions] = useState<PracticeQuestion[]>([]);
  const [history, setHistory] = useState<PracticeResultSummary[]>([]);
  const [answer, setAnswer] = useState("");
  const [confidence, setConfidence] =
    useState<PracticeResult["self_rating"]>("unsure");
  const [result, setResult] = useState<PracticeResult | null>(null);
  const [checked, setChecked] = useState<number[]>([]);
  const [mistake, setMistake] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const routeId = Number(params.get("route"));
  const manualQuestionId = Number(params.get("question"));
  const manualQuestions = questions.filter((item) => item.route_id === null);
  const activeRoute = routes.find((item) => item.id === routeId) ?? routes[0];
  const question =
    (manualQuestionId &&
      manualQuestions.find((item) => item.id === manualQuestionId)) ||
    questions.find((item) => item.route_id === activeRoute?.id);
  const selectorValue =
    manualQuestionId && question?.route_id === null
      ? `question:${manualQuestionId}`
      : `route:${activeRoute?.id ?? ""}`;

  useEffect(() => {
    setLoaded(false);
    setRoutes([]);
    setQuestions([]);
    setHistory([]);
    setResult(null);
    setAnswer("");
    setError("");
    if (!course) return;
    let live = true;
    Promise.all([
      api.practiceRoutes(course.id),
      api.questions(course.id),
      api.practiceResults(course.id),
    ])
      .then(([routeRows, questionPage, resultPage]) => {
        if (!live) return;
        setRoutes(routeRows);
        setQuestions(questionPage.items);
        setHistory(resultPage.items);
        setLoaded(true);
      })
      .catch((issue) => live && setError((issue as Error).message));
    return () => {
      live = false;
    };
  }, [course?.id]);

  function chooseRoute(id: number) {
    setParams({ route: String(id) });
    setAnswer("");
    setResult(null);
    setChecked([]);
    setMistake("");
    setNotice("");
  }

  function chooseQuestion(id: number) {
    setParams({ question: String(id) });
    setAnswer("");
    setResult(null);
    setChecked([]);
    setMistake("");
    setNotice("");
  }

  async function publish() {
    if (!course || !activeRoute) return;
    setBusy(true);
    setError("");
    try {
      const item = await api.publishQuestion(course.id, activeRoute.id);
      setQuestions((old) => [item, ...old.filter((row) => row.id !== item.id)]);
      setRoutes((old) =>
        old.map((row) =>
          row.id === activeRoute.id ? { ...row, question_id: item.id } : row,
        ),
      );
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!question || !answer.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await api.submitPractice(question.id, answer, confidence);
      setResult(saved);
      setHistory((old) => [summary(saved), ...old]);
      setChecked([]);
      setMistake("");
      setNotice(t("Answer saved.", "答案已保存。"));
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveReview() {
    if (!result) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await api.reviewPractice(result.id, checked, mistake);
      setResult(saved);
      setHistory((old) =>
        old.map((row) => (row.id === saved.id ? summary(saved) : row)),
      );
      setNotice(
        t("Self-check saved. Mastery unchanged.", "已保存自查。掌握度不变。"),
      );
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function openResult(item: PracticeResultSummary) {
    setBusy(true);
    setError("");
    try {
      const saved = await api.practiceResult(item.id);
      const old = questions.find((row) => row.id === item.question_id);
      if (old?.route_id) chooseRoute(old.route_id);
      else if (old) chooseQuestion(old.id);
      setResult(saved);
      setAnswer(saved.answer_text);
      setChecked(saved.checked_steps ?? []);
      setMistake(saved.mistake_note ?? "");
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const hasQuestions = routes.length > 0 || manualQuestions.length > 0;
  return (
    <>
      <Heading
        course={course}
        title={t("Exam Prep · Application", "考试准备 · 灵活应用")}
        action={
          <Link className="button" to="/exam">
            {t("Exam Prep", "考试准备")}
          </Link>
        }
      />
      {!course ? (
        <CourseNeeded />
      ) : (
        <>
          {error && (
            <Feedback tone="error" className="error-banner">
              {error}
            </Feedback>
          )}
          {notice && <Feedback className="learning-notice">{notice}</Feedback>}
          {!loaded && !error && (
            <Feedback as="p" tone="loading">
              {t("Loading questions…", "正在加载题目…")}
            </Feedback>
          )}
          {loaded && (
            <div className="practice-layout">
              {hasQuestions && (
                <section className="panel practice-workspace">
                  <label className="practice-route-picker">
                    <Select
                      aria-label={t(
                        "Select a route or question",
                        "选择路线或题目",
                      )}
                      value={selectorValue}
                      onChange={(event) => {
                        const [kind, id] = event.target.value.split(":");
                        if (kind === "question") chooseQuestion(Number(id));
                        else chooseRoute(Number(id));
                      }}
                    >
                      {routes.map((item) => (
                        <option key={item.id} value={`route:${item.id}`}>
                          {label(item.title)}
                        </option>
                      ))}
                      {manualQuestions.map((item) => (
                        <option key={item.id} value={`question:${item.id}`}>
                          {item.title} {t("· student-authored", "· 学生自拟")}{" "}
                          {item.question_type}
                        </option>
                      ))}
                    </Select>
                  </label>
                  {!manualQuestionId &&
                    activeRoute?.provenance === "reference_fixture" && (
                      <p className="practice-source-note">
                        {t(
                          "Reference route · unverified course analysis",
                          "参考路线 · 课程分析待核实",
                        )}
                      </p>
                    )}
                  {!question ? (
                    <EmptyState
                      as="div"
                      variant="inline"
                      className="practice-empty"
                    >
                      <button
                        className="button primary"
                        type="button"
                        disabled={busy}
                        onClick={() => void publish()}
                      >
                        {t("Prepare question", "准备练习")}
                      </button>
                    </EmptyState>
                  ) : (
                    <>
                      <div className="eyebrow practice-kind">
                        {question.question_type === "route"
                          ? t("ROUTE / REASONING APPLICATION", "推理应用")
                          : t(
                              `${question.question_type.toUpperCase()} / STUDENT-AUTHORED`,
                              "学生自拟",
                            )}
                      </div>
                      <p className="practice-prompt" key={question.id}>
                        {question.question_type === "route"
                          ? prose(question.prompt)
                          : question.prompt}
                      </p>
                      <form onSubmit={(event) => void submit(event)}>
                        <label
                          className="practice-answer-label"
                          htmlFor="practice-answer"
                        >
                          {t("Your answer", "你的回答")}
                        </label>
                        <TextArea
                          id="practice-answer"
                          rows={7}
                          maxLength={10000}
                          required
                          value={answer}
                          onChange={(event) => setAnswer(event.target.value)}
                        />
                        <div className="practice-actions">
                          <label>
                            {t("Confidence", "把握程度")}{" "}
                            <Select
                              value={confidence}
                              onChange={(event) =>
                                setConfidence(
                                  event.target
                                    .value as PracticeResult["self_rating"],
                                )
                              }
                            >
                              <option value="unsure">
                                {t("Unsure", "没有把握")}
                              </option>
                              <option value="partial">
                                {t("Partly confident", "有一些把握")}
                              </option>
                              <option value="confident">
                                {t("Confident", "有把握")}
                              </option>
                            </Select>
                          </label>
                          <button
                            className="button primary"
                            disabled={
                              busy ||
                              !answer.trim() ||
                              result?.question_id === question.id
                            }
                          >
                            {t(
                              "Submit and reveal rubric",
                              "提交并查看评分标准",
                            )}
                          </button>
                          <button
                            className="button"
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setAnswer("");
                              setResult(null);
                              setChecked([]);
                              setMistake("");
                              setNotice("");
                            }}
                          >
                            {t("Reset attempt", "重置本次作答")}
                          </button>
                        </div>
                      </form>
                      {result?.question_id === question.id && (
                        <div className="practice-rubric">
                          <h3>
                            {question.question_type === "route"
                              ? t(
                                  "Self-check · Course route",
                                  "自查 · 课程路线",
                                )
                              : t(
                                  "Self-check · Student criteria",
                                  "自查 · 学生自拟标准",
                                )}
                          </h3>
                          {result.rubric.map((step, index) => (
                            <label
                              className="practice-step"
                              key={`${result.id}-${index}`}
                            >
                              <input
                                type="checkbox"
                                checked={checked.includes(index)}
                                onChange={(event) =>
                                  setChecked((old) =>
                                    event.target.checked
                                      ? [...old, index]
                                      : old.filter((value) => value !== index),
                                  )
                                }
                              />
                              <span>
                                <strong>{label(step.concept_title)}</strong>
                                <small>{step.criterion}</small>
                                <Link
                                  to={`/knowledge?concept=${step.concept_id}`}
                                >
                                  {t(
                                    "Inspect concept and source ·",
                                    "查看概念与来源 ·",
                                  )}{" "}
                                  <Locator
                                    kind={step.locator_kind}
                                    index={step.locator_index}
                                  />
                                </Link>
                              </span>
                            </label>
                          ))}
                          <label className="practice-mistake">
                            {t(
                              "Missing reasoning or misconception",
                              "遗漏或理解偏差",
                            )}
                            <TextArea
                              rows={3}
                              maxLength={4000}
                              value={mistake}
                              onChange={(event) =>
                                setMistake(event.target.value)
                              }
                              placeholder={t(
                                "What would you fix in your next answer?",
                                "下次如何改进？",
                              )}
                            />
                          </label>
                          <div className="practice-review-actions">
                            <strong>
                              <ProgressMeter
                                compact
                                value={checked.length}
                                total={result.rubric.length}
                                label={t("Self-check", "自查进度")}
                              />{" "}
                              {checked.length} / {result.rubric.length}{" "}
                              {t("self-checked", "已自查")}
                            </strong>
                            <button
                              className="button primary"
                              type="button"
                              disabled={busy}
                              onClick={() => void saveReview()}
                            >
                              {t("Save self-check", "保存自查")}
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </section>
              )}
              <aside className="practice-aside">
                {history.length > 0 && (
                  <section className="panel">
                    <h2>{t("Practice history", "练习记录")}</h2>
                    {history.map((item) => (
                      <div className="practice-history-row" key={item.id}>
                        <span>
                          <strong>
                            {questions.find(
                              (row) => row.id === item.question_id,
                            )?.title || `Question ${item.question_id}`}
                          </strong>
                          <small>
                            {item.reviewed_at
                              ? `${item.checked_count} self-checked`
                              : t("Awaiting self-check", "待自查")}{" "}
                            · {new Date(item.created_at).toLocaleString()}
                          </small>
                        </span>
                        <button
                          className="button"
                          type="button"
                          disabled={busy}
                          onClick={() => void openResult(item)}
                        >
                          {t("Open", "打开")}
                        </button>
                      </div>
                    ))}
                  </section>
                )}
                <QuestionAuthor
                  courseId={course.id}
                  onCreated={(item) => {
                    setQuestions((old) => [item, ...old]);
                    chooseQuestion(item.id);
                  }}
                >
                  {!hasQuestions && (
                    <>
                      <ClipboardCheck
                        className="icon-prominent"
                        aria-hidden="true"
                      />
                      <strong>
                        {t("No application questions yet", "还没有应用练习题")}
                      </strong>
                      <Link className="button" to="/knowledge">
                        {t("Open map", "知识地图")}
                      </Link>
                    </>
                  )}
                </QuestionAuthor>
              </aside>
            </div>
          )}
        </>
      )}
    </>
  );
}
