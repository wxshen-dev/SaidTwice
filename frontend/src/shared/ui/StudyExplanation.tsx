import { usePageTurn } from "./usePageTurn";
import { Tabs } from "./design/Tabs";
import { Select } from "./design/Fields";
import { useMapText } from "./MapLanguage";
import { useState } from "react";
import type { Concept } from "../api";
import { useLanguage } from "./Language";
import { ChevronLeft, ChevronRight } from "lucide-react";

export function StudyExplanation({
  concept,
  tabs = false,
}: {
  concept: Concept;
  tabs?: boolean;
}) {
  const { t, language } = useLanguage();
  const { label, prose } = useMapText(concept.translations);
  const [position, setPosition] = useState(0);
  const parts = concept.explanation_parts ?? [];
  const index = Math.min(position, Math.max(parts.length - 1, 0));
  const pageTurn = usePageTurn(index);
  const part = parts[index];
  const english = part?.english || (!part && concept.english_text);
  const what = part?.what ?? concept.what_text;
  const why = part?.why ?? concept.why_text;
  const example = part?.example ?? concept.example_text;
  const showEnglish =
    english && english !== what && (language !== "zh" || !what);
  return (
    <section className="study-explanation">
      {part && tabs && parts.length > 1 && (
        <Tabs
          className="part-tabs"
          role="group"
          aria-label={t("Choose a topic", "选择分项")}
        >
          {parts.map((entry, i) => (
            <button
              type="button"
              key={i}
              title={label(entry.title)}
              aria-pressed={i === index}
              onClick={() => setPosition(i)}
            >
              {prose(entry.title)}
            </button>
          ))}
        </Tabs>
      )}
      {part && (!tabs || parts.length === 1) && (
        <header>
          {parts.length > 1 ? (
            <Select
              className="study-parts"
              aria-label={t("Choose a topic", "选择分项")}
              title={label(part.title)}
              value={index}
              onChange={(e) => setPosition(Number(e.target.value))}
            >
              {parts.map((entry, i) => (
                <option key={i} value={i}>
                  {label(entry.title)}
                </option>
              ))}
            </Select>
          ) : (
            <strong>{label(part.title)}</strong>
          )}
          {parts.length > 1 && (
            <div>
              <button
                className="button compact icon-only quiet"
                type="button"
                aria-label={t("Previous part", "上一项")}
                disabled={!index}
                onClick={() => setPosition(index - 1)}
              >
                <ChevronLeft className="icon-tool" />
              </button>
              <small>
                {index + 1} / {parts.length}
              </small>
              <button
                className="button compact icon-only quiet"
                type="button"
                aria-label={t("Next part", "下一项")}
                disabled={index === parts.length - 1}
                onClick={() => setPosition(index + 1)}
              >
                <ChevronRight className="icon-tool" />
              </button>
            </div>
          )}
        </header>
      )}
      <div key={index} className={pageTurn} aria-live="polite">
        {parts.length > 1 && (!tabs || label(part.title).length > 24) && (
          <strong className="study-part-full">{label(part.title)}</strong>
        )}
        {showEnglish && (
          <p lang="en">
            <b>{t("In English", "英语表达")}</b> · {english}
          </p>
        )}
        {what && what !== concept.summary && (
          <p>
            <b>
              {part?.title === "Self-check"
                ? t("Question", "问题")
                : t("Meaning", "含义")}
            </b>{" "}
            · {prose(what)}
          </p>
        )}
        {why && why !== concept.why_matters && (
          <p>
            <b>
              {part?.title === "Self-check"
                ? t("Answer", "解答")
                : t("Why", "原因")}
            </b>{" "}
            · {prose(why)}
          </p>
        )}
        {example && (
          <p>
            <b>{t("Example", "示例")}</b> · {prose(example)}
          </p>
        )}
      </div>
      {part && concept.example_text && concept.example_text !== example && (
        <p>
          <b>{t("Course example", "课程示例")}</b> ·{" "}
          {prose(concept.example_text)}
        </p>
      )}
      {concept.traps_text && (
        <p>
          <b>{t("Watch for", "易错点")}</b> · {prose(concept.traps_text)}
        </p>
      )}
    </section>
  );
}
