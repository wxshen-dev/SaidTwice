import { StudyDialog } from "../../shared/ui/StudyInputs";
import { Feedback } from "../../shared/ui/design/Information";
import { TextArea } from "../../shared/ui/design/Fields";
import { GuideLesson } from "./StudyGuide";
import { useMapText } from "../../shared/ui/MapLanguage";
import { StudyExplanation } from "../../shared/ui/StudyExplanation";
import { useLanguage } from "../../shared/ui/Language";
import { useEffect, useState, type ReactNode, type FormEvent } from "react";
import {
  api,
  type Concept,
  type Course,
  type ExplanationPart,
} from "../../shared/api";

const fields = [
  ["what_text", "WHAT"],
  ["why_text", "WHY"],
  ["example_text", "EXAMPLE"],
  ["english_text", "ENGLISH PHRASING"],
  ["traps_text", "COMMON TRAPS"],
] as const;
type FieldKey = (typeof fields)[number][0];
const blankPart = (): ExplanationPart => ({
  title: "",
  what: "",
  why: "",
  example: "",
  english: "",
});

export function ConceptLearningFields({
  children,
  sources,
  course,
  concept,
  onSaved,
}: {
  children: ReactNode;
  sources: ReactNode;
  course: Course;
  concept: Concept;
  onSaved: () => void;
}) {
  const { t } = useLanguage();
  const { label } = useMapText();

  const names = {
    what_text: "含义",
    why_text: "思路",
    example_text: "示例",
    english_text: "英语表达",
    traps_text: "常见误区",
  };
  const [editor, setEditor] = useState(false);
  const [values, setValues] = useState<Record<FieldKey, string>>({
    what_text: concept.what_text ?? "",
    why_text: concept.why_text ?? "",
    example_text: concept.example_text ?? "",
    english_text: concept.english_text ?? "",
    traps_text: concept.traps_text ?? "",
  });
  const [whyMatters, setWhyMatters] = useState(concept.why_matters ?? "");
  const [parts, setParts] = useState<ExplanationPart[]>(
    concept.explanation_parts ?? [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    setValues({
      what_text: concept.what_text ?? "",
      why_text: concept.why_text ?? "",
      example_text: concept.example_text ?? "",
      english_text: concept.english_text ?? "",
      traps_text: concept.traps_text ?? "",
    });
    setWhyMatters(concept.why_matters ?? "");
    setParts(concept.explanation_parts ?? []);
    setError("");
    setNotice("");
  }, [concept]);
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.updateConcept(course.id, concept.id, {
        ...Object.fromEntries(
          fields.map(([key]) => [key, values[key].trim() || null]),
        ),
        why_matters: whyMatters.trim() || null,
        explanation_parts: parts
          .filter((part) => part.title.trim())
          .map((part) => ({
            title: part.title.trim(),
            what: part.what.trim(),
            why: part.why.trim(),
            example: part.example.trim(),
            english: part.english.trim(),
          })),
      });
      setNotice(t("Course-specific study fields saved.", "已保存学习内容。"));
      onSaved();
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function editPart(index: number, key: keyof ExplanationPart, value: string) {
    setParts((current) =>
      current.map((part, position) =>
        position === index ? { ...part, [key]: value } : part,
      ),
    );
  }
  return (
    <>
      <div className="concept-title">
        <h2>{label(concept.title)}</h2>
        {sources}
        <button
          className="button compact"
          aria-haspopup="dialog"
          onClick={() => setEditor(true)}
        >
          {t("Edit", "编辑")}
        </button>
      </div>
      {children}
      <div className="graph-learning-fields">
        <StudyExplanation key={concept.id} concept={concept} />
        {concept.study_guide && (
          <GuideLesson key={concept.id} guide={concept.study_guide} />
        )}
        {editor && (
          <StudyDialog
            kind="sheet"
            title={t("Edit study notes", "编辑学习内容")}
            busy={busy}
            onClose={() => setEditor(false)}
          >
            <form onSubmit={(event) => void save(event)}>
              <label>
                {t("WHY THIS MATTERS", "为什么重要")}
                <TextArea
                  rows={3}
                  maxLength={5000}
                  value={whyMatters}
                  onChange={(event) => setWhyMatters(event.target.value)}
                />
              </label>
              {fields.map(([key, label]) => (
                <label key={key}>
                  {t(label, names[key])}
                  <TextArea
                    rows={3}
                    maxLength={5000}
                    value={values[key]}
                    onChange={(event) =>
                      setValues((current) => ({
                        ...current,
                        [key]: event.target.value,
                      }))
                    }
                  />
                </label>
              ))}
              <div className="graph-section-title">
                {t("EXPLANATION PARTS", "分项解释")}
              </div>
              {parts.map((part, index) => (
                <fieldset key={index}>
                  <legend>
                    {t("Part", "第")} {index + 1}
                  </legend>
                  {(
                    ["title", "what", "why", "example", "english"] as const
                  ).map((key) => (
                    <label key={key}>
                      {t(
                        key.toUpperCase(),
                        {
                          title: "标题",
                          what: "含义",
                          why: "思路",
                          example: "示例",
                          english: "英语表达",
                        }[key],
                      )}
                      <TextArea
                        rows={key === "title" ? 1 : 2}
                        maxLength={key === "title" ? 240 : 5000}
                        value={part[key]}
                        onChange={(event) =>
                          editPart(index, key, event.target.value)
                        }
                      />
                    </label>
                  ))}
                  <button
                    className="button compact"
                    type="button"
                    onClick={() =>
                      setParts((current) =>
                        current.filter((_, position) => position !== index),
                      )
                    }
                  >
                    {t("Remove part", "移除本项")}
                  </button>
                </fieldset>
              ))}
              <div className="graph-learning-actions">
                <button
                  className="button"
                  type="button"
                  disabled={parts.length >= 10}
                  onClick={() =>
                    setParts((current) => [...current, blankPart()])
                  }
                >
                  {t("Add explanation part", "添加分项解释")}
                </button>
                <button className="button primary" disabled={busy}>
                  {t("Save study fields", "保存学习内容")}
                </button>
              </div>
            </form>
            {error && (
              <Feedback tone="error" className="form-error">
                {error}
              </Feedback>
            )}
            {notice && <Feedback className="notice">{notice}</Feedback>}
          </StudyDialog>
        )}
      </div>
    </>
  );
}
