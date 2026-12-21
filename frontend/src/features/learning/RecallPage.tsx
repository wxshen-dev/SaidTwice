import { EmptyState, Feedback } from "../../shared/ui/design/Information";
import { Select, TextArea } from "../../shared/ui/design/Fields";
import {useMapText} from "../../shared/ui/MapLanguage";
import { StudyExplanation } from "../../shared/ui/StudyExplanation";
import { useLanguage } from "../../shared/ui/Language";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import {
  api,
  type Attempt,
  type Course,
  type StudyContext,
  type StudyOption,
} from "../../shared/api";
import { CourseNeeded, Heading, Locator } from "./components";
import "./learning.css";
import "./study.css";

export function RecallPage({ course }: { course: Course | null }) {
  const { t } = useLanguage();
  const {label}=useMapText();

  const [params, setParams] = useSearchParams();
  const conceptId = Number(params.get("concept"));
  const [concepts, setConcepts] = useState<StudyOption[]>([]);
  const [context, setContext] = useState<StudyContext | null>(null);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [answer, setAnswer] = useState("");
  const [rating, setRating] = useState<Attempt["self_rating"]>("unsure");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const detail = context?.concept;
 const {prose}=useMapText(detail?.translations);

  useEffect(() => {
    setConcepts([]);
    setContext(null);
    setAttempts([]);
    setError("");
    if (!course) return;
    let live = true;
    api
      .studyOptions(course.id)
      .then((items) => {
        if (!live) return;
        setConcepts(items);
        if (!conceptId && items[0])
          setParams({ concept: String(items[0].id) }, { replace: true });
      })
      .catch((issue) => live && setError((issue as Error).message));
    return () => {
      live = false;
    };
  }, [course?.id]);

  useEffect(() => {
    setContext(null);
    setAttempts([]);
    setAnswer("");
    setNotice("");
    if (!course || !conceptId) return;
    let live = true;
    Promise.all([
      api.studyContext(course.id, conceptId),
      api.attempts(course.id, conceptId),
    ])
      .then(([study, history]) => {
        if (live) {
          setContext(study);
          setAttempts(history.items);
        }
      })
      .catch((issue) => live && setError((issue as Error).message));
    return () => {
      live = false;
    };
  }, [course?.id, conceptId]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!course || !detail) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await api.createAttempt(course.id, {
        concept_id: detail.id,
        answer_text: answer,
        self_rating: rating,
      });
      const history = await api.attempts(course.id, detail.id);
      setAttempts(history.items);
      setAnswer("");
      setNotice(
        t("Recall saved. Mastery unchanged.", "回忆已保存，掌握度不变。"),
      );
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Heading
        course={course}
        title={t("Active recall", "主动回忆")}
        action={
          <Link className="button" to="/knowledge">
            {t("Knowledge", "知识地图")}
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
          {notice && (
            <Feedback className="learning-notice">
              {notice}
            </Feedback>
          )}
          {!detail && !concepts.length && !conceptId ? (
            !error && (
              <EmptyState className="panel learning-empty">
                <h2>{t("No concepts to review yet", "暂无可复习的概念")}</h2>
                <Link className="button" to="/knowledge">
                  {t("Open Knowledge", "打开知识地图")}
                </Link>
              </EmptyState>
            )
          ) : (
            <div className="study-layout">
              <div>
                <section className="panel study-card study-rich-card">
                  <div className="study-title-row">
                    <Select
                      aria-label={t("Choose concept", "选择概念")}
                      id="study-concept"
                      value={conceptId || ""}
                      onChange={(event) =>
                        setParams({ concept: event.target.value })
                      }
                    >
                      {detail &&
                        !concepts.some((item) => item.id === detail.id) && (
                          <option value={detail.id}>{label(detail.title)}</option>
                        )}
                      {concepts.length ? (
                        concepts.map((item) => (
                          <option value={item.id} key={item.id}>
                            {label(item.title)}
                          </option>
                        ))
                      ) : (
                        <option value="">{t("No concepts", "暂无概念")}</option>
                      )}
                    </Select>
                    {detail && (
                      <span key={detail.id} className="motion-rise">
                        {detail.evidence_level}
                        {detail.provenance === "reference_fixture" &&
                          t(" · Unverified reference", " · 未核实的参考资料")}
                      </span>
                    )}
                  </div>
                  {detail ? (
                    <>
                      {detail.why_matters && (
                        <p className="study-why-matters">
                          {prose(detail.why_matters)}
                        </p>
                      )}
                      <p
                        className="study-summary motion-fade"
                        key={"summary-" + detail.id}
                      >
                        {prose(detail.summary)}
                      </p>
                      <StudyExplanation key={detail.id} concept={detail} />
                      <div className="study-source-block">
                        <header>
                          <div className="eyebrow">
                            {t("ORIGINAL SOURCE ·", "原文 ·")}{" "}
                            {detail.source_title}
                          </div>
                          <p>
                            <Locator
                              kind={detail.locator_kind}
                              index={detail.locator_index}
                            />
                          </p>
                        </header>
                        <blockquote>
                          {detail.source_text ||
                            t(
                              "Source text unavailable; inspect the original material.",
                              "无法读取文本，请查看原件。",
                            )}
                        </blockquote>
                      </div>
                    </>
                  ) : (
                    <Feedback as="p" tone="loading">
                      {t("Loading concept…", "正在加载概念…")}
                    </Feedback>
                  )}
                </section>
              </div>
              <aside>
                {detail && (
                  <form
                    className="panel recall-form"
                    onSubmit={(event) => void save(event)}
                  >
                    <h3>{t("In your own words", "用自己的话说")}</h3>
                    <label>
                      {t("Explain it in your own words", "用自己的话解释")}
                      <TextArea
                        required
                        rows={5}
                        maxLength={10000}
                        value={answer}
                        onChange={(event) => setAnswer(event.target.value)}
                      />
                    </label>
                    <div className="recall-controls">
                      <label>
                        {t("Your confidence", "你的把握程度")}
                        <Select
                          value={rating}
                          onChange={(event) =>
                            setRating(
                              event.target.value as Attempt["self_rating"],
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
                      <div className="study-recall-actions">
                        <button
                          className="button primary"
                          disabled={saving || !answer.trim()}
                        >
                          {t("Save recall", "保存回忆")}
                        </button>
                        {context?.practice_route_id && (
                          <Link
                            className="button"
                            to={`/exam/application?route=${context.practice_route_id}`}
                          >
                            {t("Practice reasoning route", "练习推理路线")}
                          </Link>
                        )}
                      </div>
                    </div>
                  </form>
                )}
                {!!context?.signals.length && (
                  <section className="panel study-context-panel">
                    <h3 className="study-evidence-title">
                      {t("Professor context", "教授重点")}
                      <Link to={`/knowledge?concept=${context.concept.id}`}>
                        {t("View in map", "在地图中查看")}
                      </Link>
                    </h3>
                    {context.signals.map((signal) => (
                      <div className="study-signal" key={signal.id}>
                        <small>
                          {signal.evidence_level} ·{" "}
                          {signal.claim_kind.replaceAll("_", " ")} ·{" "}
                          {signal.verification}
                        </small>
                        <strong>{signal.title}</strong>
                        <p>{signal.rationale}</p>
                        {signal.claim_text !== signal.rationale && (
                          <blockquote>{signal.claim_text}</blockquote>
                        )}
                      </div>
                    ))}
                  </section>
                )}
                {!!context?.related.length && (
                  <section className="panel study-context-panel">
                    <h3>{t("Connected concepts", "关联概念")}</h3>
                    {context.related.map((item) => (
                      <Link
                        className="study-related"
                        key={`${item.id}-${item.direction}`}
                        to={`/knowledge/recall?concept=${item.id}`}
                      >
                        <strong>{label(item.title)}</strong>
                        <span>
                          {item.direction === "outgoing" ? "→" : "←"}{" "}
                          {label(item.relation)}
                        </span>
                      </Link>
                    ))}
                  </section>
                )}
                {attempts.length > 0 && (
                  <section className="panel study-context-panel study-history">
                    <h3>{t("Recall history", "回忆记录")}</h3>
                    {attempts.map((item) => (
                      <div className="attempt-row" key={item.id}>
                        <small>
                          {new Date(item.created_at).toLocaleString()}{" "}
                          {t("· Self-rated", "· 自评")} {t(item.self_rating,({confident:"有把握",unsure:"没有把握",partial:"有一些把握"})[item.self_rating])}
                        </small>
                        <p>{item.answer_text}</p>
                      </div>
                    ))}
                  </section>
                )}
              </aside>
            </div>
          )}
        </>
      )}
    </>
  );
}
