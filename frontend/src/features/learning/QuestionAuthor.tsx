import { Feedback } from "../../shared/ui/design/Information";
import { Input, Select, TextArea } from "../../shared/ui/design/Fields";
import { useLanguage } from "../../shared/ui/Language";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  api,
  type ManualQuestionInput,
  type PracticeQuestion,
  type StudyOption,
} from "../../shared/api";

export function QuestionAuthor({
  children,
  courseId,
  onCreated,
}: {
  children?: ReactNode;
  courseId: number;
  onCreated: (question: PracticeQuestion) => void;
}) {
  const { t } = useLanguage();

  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<StudyOption[]>([]);
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [kind, setKind] =
    useState<ManualQuestionInput["question_type"]>("recall");
  const [criteria, setCriteria] = useState<ManualQuestionInput["criteria"]>([
    { concept_id: 0, criterion: "" },
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setOpen(false);
    setOptions([]);
    setError("");
  }, [courseId]);

  async function show() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    setError("");
    try {
      const items = await api.studyOptions(courseId);
      setOptions(items);
      setCriteria((old) =>
        old.map((item) => ({
          ...item,
          concept_id: item.concept_id || items[0]?.id || 0,
        })),
      );
    } catch (issue) {
      setError((issue as Error).message);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const created = await api.createPracticeQuestion(courseId, {
        title: title.trim(),
        prompt: prompt.trim(),
        question_type: kind,
        criteria: criteria.map((item) => ({
          concept_id: item.concept_id,
          criterion: item.criterion.trim(),
        })),
      });
      onCreated(created);
      setTitle("");
      setPrompt("");
      setCriteria([{ concept_id: options[0]?.id || 0, criterion: "" }]);
      setOpen(false);
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel practice-author">
      <div className="practice-author-tools">
        {open ? <strong>{t("Create question", "创建题目")}</strong> : children}
        <button
          className={open ? "button" : "button primary"}
          type="button"
          onClick={() => void show()}
        >
          {open
            ? t("Close editor", "关闭编辑")
            : t("Create question", "创建题目")}
        </button>
      </div>
      {open && (
        <form onSubmit={(event) => void save(event)}>
          {error && (
            <Feedback tone="error" className="error-banner">
              {error}
            </Feedback>
          )}
          {!options.length ? (
            <p>
              {t(
                "Add a source-linked concept in Knowledge before writing a question.",
                "请先在知识地图中添加有出处的概念。",
              )}
            </p>
          ) : (
            <>
              <label>
                {t("Question type", "题型")}
                <Select
                  value={kind}
                  onChange={(event) =>
                    setKind(
                      event.target
                        .value as ManualQuestionInput["question_type"],
                    )
                  }
                >
                  <option value="recall">{t("Recall", "回忆")}</option>
                  <option value="comparison">{t("Comparison", "比较")}</option>
                  <option value="case">
                    {t("Case application", "案例应用")}
                  </option>
                </Select>
              </label>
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
                {t("Question prompt", "题干")}
                <TextArea
                  required
                  rows={4}
                  maxLength={4000}
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                />
              </label>
              <h3>{t("Reasoning criteria", "推理标准")}</h3>
              {criteria.map((item, index) => (
                <div className="practice-author-criterion" key={index}>
                  <label>
                    {t("Source concept", "来源概念")}
                    <Select
                      value={item.concept_id}
                      onChange={(event) =>
                        setCriteria((old) =>
                          old.map((row, position) =>
                            position === index
                              ? {
                                  ...row,
                                  concept_id: Number(event.target.value),
                                }
                              : row,
                          ),
                        )
                      }
                    >
                      {options.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.title}
                        </option>
                      ))}
                    </Select>
                  </label>
                  <label>
                    {t("Step to check", "待检查步骤")}
                    <TextArea
                      required
                      rows={2}
                      maxLength={4000}
                      value={item.criterion}
                      onChange={(event) =>
                        setCriteria((old) =>
                          old.map((row, position) =>
                            position === index
                              ? { ...row, criterion: event.target.value }
                              : row,
                          ),
                        )
                      }
                    />
                  </label>
                  {criteria.length > 1 && (
                    <button
                      className="button compact"
                      type="button"
                      onClick={() =>
                        setCriteria((old) =>
                          old.filter((_, position) => position !== index),
                        )
                      }
                    >
                      {t("Remove step", "移除步骤")}
                    </button>
                  )}
                </div>
              ))}
              <div className="practice-author-actions">
                <button
                  className="button"
                  type="button"
                  disabled={criteria.length >= 10}
                  onClick={() =>
                    setCriteria((old) => [
                      ...old,
                      { concept_id: options[0].id, criterion: "" },
                    ])
                  }
                >
                  {t("Add step", "添加步骤")}
                </button>
                <button
                  className="button primary"
                  disabled={
                    busy || (kind === "comparison" && criteria.length < 2)
                  }
                >
                  {t("Save question", "保存题目")}
                </button>
              </div>
              {criteria.length > 1 && (
                <small>
                  {t(
                    "Use a different concept for each criterion.",
                    "每项标准对应不同概念。",
                  )}
                </small>
              )}
            </>
          )}
        </form>
      )}
    </section>
  );
}
