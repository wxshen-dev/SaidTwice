import { Feedback } from "../../shared/ui/design/Information";
import { Input, TextArea } from "../../shared/ui/design/Fields";
import {useMapText} from "../../shared/ui/MapLanguage";
import { useLanguage } from "../../shared/ui/Language";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import {
  api,
  type Exam,
  type MockExam,
  type MockExamSummary,
} from "../../shared/api";

function elapsed(start: string, end: string): string {
  const seconds = Math.floor(
    Math.max(0, Date.parse(end) - Date.parse(start)) / 1000,
  );
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function MockExamPanel({ exam }: { exam: Exam }) {
  const { t } = useLanguage();
  const {label}=useMapText();

  const [runs, setRuns] = useState<MockExamSummary[]>([]);
  const [run, setRun] = useState<MockExam | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [count, setCount] = useState(5);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!run || run.status !== "in_progress") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [run?.id, run?.status]);

  useEffect(() => {
    setRuns([]);
    setRun(null);
    setDrafts({});
    setError("");
    setNotice("");
    let live = true;
    api
      .mockExams(exam.id)
      .then((page) => {
        if (live) setRuns(page.items);
      })
      .catch((issue) => {
        if (live) setError((issue as Error).message);
      });
    return () => {
      live = false;
    };
  }, [exam.id]);

  async function start() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const created = await api.startMockExam(exam.id, count);
      setRun(created);
      setDrafts(created.answers);
      setRuns((await api.mockExams(exam.id)).items);
      setNotice(t("Mock exam started.", "模拟考试已开始。"));
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function open(id: number) {
    setBusy(true);
    setError("");
    try {
      const opened = await api.mockExam(id);
      setRun(opened);
      setDrafts(opened.answers);
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function save(questionId: number) {
    if (!run) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await api.saveMockAnswer(
        run.id,
        questionId,
        drafts[String(questionId)] || "",
      );
      setRun(saved);
      setRuns((await api.mockExams(exam.id)).items);
      setNotice(t("Answer saved.", "答案已保存。"));
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!run) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const submitted = await api.submitMockExam(run.id);
      setRun(submitted);
      setRuns((await api.mockExams(exam.id)).items);
      setNotice(
        t(
          "Submitted for self-review. Mastery unchanged.",
          "已提交自查，掌握度不变。",
        ),
      );
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="panel mock-exam-panel"
      aria-label={t("Mock exam", "模拟考试")}
    >
      <div className="exam-panel-title">
        <h3>{t("Question bank · Self-review", "题库自查")}</h3>
        <span>{t("Self-review · No AI score", "自查 · 无 AI 评分")}</span>
      </div>
      <p className="source-note">
        {t("Rules:", "规则")}{" "}
        {exam.rules_source ||
          t(
            "Add a rule source in assessment settings.",
            "请在考核设置中填写规则来源。",
          )}
      </p>
      <div className="mock-exam-actions">
        <label>
          {t("Questions", "题目")}{" "}
          <Input
            type="number"
            min={1}
            max={10}
            value={count}
            onChange={(event) => setCount(Number(event.target.value))}
          />
        </label>
        <button
          className="button primary"
          disabled={busy || !exam.rules_source}
          onClick={() => void start()}
        >
          {t("Start self-review", "开始自查")}
        </button>
      </div>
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
      {runs.length > 0 && (
        <div className="mock-exam-runs">
          <strong>{t("Saved runs", "历史记录")}</strong>
          {runs.map((item) => (
            <button
              className="button"
              type="button"
              key={item.id}
              disabled={busy}
              onClick={() => void open(item.id)}
            >
              {t("Run", "第")} {item.id} ·{" "}
              {item.status === "submitted"
                ? t("Submitted", "已提交")
                : `${item.answered_count}/${item.question_count} saved`}
            </button>
          ))}
        </div>
      )}
      {run && (
        <div className="mock-exam-workspace">
          <p>
            <strong>
              {t("Run", "第")} {run.id}
            </strong>{" "}
            ·{" "}
            {run.status === "submitted"
              ? t("Submitted", "已提交")
              : `${Object.keys(run.answers).length}/${run.questions.length} answers saved`}
          </p>
          <p className="source-note">
            {t("Elapsed:", "用时")}{" "}
            {elapsed(
              run.created_at,
              run.submitted_at || new Date(now).toISOString(),
            )}{" "}
            {t("· No time limit recorded", "· 未记录限时")}
          </p>
          <p className="source-note">
            {t("Rule source saved with this run:", "本次规则来源")}{" "}
            {run.rules_note}
          </p>
          {run.questions.map((question, index) => (
            <article className="mock-exam-question" key={question.id}>
              <small>
                {t("Question", "题目")} {index + 1} · {question.question_type} ·{" "}
                {question.provenance === "student"
                  ? t("Student-authored", "学生自拟")
                  : t("Unverified source route", "未核实的推理路线")}
              </small>
              <h4>{label(question.title)}</h4>
              <p>{question.prompt}</p>
              <label>
                {t("Answer", "回答")}
                <TextArea
                  rows={6}
                  value={drafts[String(question.id)] ?? ""}
                  disabled={run.status === "submitted"}
                  onChange={(event) =>
                    setDrafts((old) => ({
                      ...old,
                      [String(question.id)]: event.target.value,
                    }))
                  }
                />
              </label>
              {run.status === "in_progress" && (
                <button
                  className="button"
                  type="button"
                  disabled={busy}
                  onClick={() => void save(question.id)}
                >
                  {t("Save answer", "保存回答")}
                </button>
              )}
              {question.rubric && (
                <div className="mock-exam-rubric">
                  <strong>
                    {t(
                      "Source-linked criteria for self-review",
                      "自查标准与出处",
                    )}
                  </strong>
                  {question.rubric.map((step, stepIndex) => (
                    <div key={stepIndex}>
                      <span>
                        {stepIndex + 1}. {step.criterion}
                      </span>
                      <Link
                        to={`/materials?material=${step.material_id}&passage=${step.source_passage_id}&locator=${step.locator_index}`}
                      >
                        {label(step.concept_title)} · {step.locator_kind}{" "}
                        {step.locator_index}
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </article>
          ))}
          {run.status === "in_progress" && (
            <button
              className="button primary"
              type="button"
              disabled={
                busy || Object.keys(run.answers).length !== run.questions.length
              }
              onClick={() => void submit()}
            >
              {t("Submit and reveal criteria", "提交并查看标准")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
