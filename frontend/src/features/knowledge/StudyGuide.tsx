import { useId, useState } from "react";
import { StudyText, useLanguage } from "../../shared/ui/Language";
import type { StudyGuide, StudyPriority } from "../../shared/api/studyAI";

export function useDepthLabels() {
  const { t } = useLanguage();
  return {
    exam: t("Exam cues", "考试线索"),
    core: t("Core concepts", "核心重点"),
    brief: t("Supporting", "辅助知识"),
  };
}

export function Depth({ guide }: { guide: StudyPriority }) {
  const { t } = useLanguage();
  const names = useDepthLabels();
  return (
    <span className="depth-name" data-depth={guide.depth}>
      {guide.basis === "teaching"
        ? t("Class focus", "课堂重点")
        : guide.basis === "foundation"
          ? t("Foundation", "关键基础")
          : names[guide.depth]}
    </span>
  );
}

function Exercise({ task }: { task: NonNullable<StudyGuide["exercise"]> }) {
  const { t, language } = useLanguage();
  const name = useId();
  const slider = task.mode === "explore";
  const [index, setIndex] = useState(slider ? 0 : -1);
  const active = task.options[index];
  return (
    <section className="guided-exercise">
      <h3>
        {t("Try it", "动手练习")} <small>{t("AI practice", "AI 练习")}</small>
      </h3>
      <p id={name}>
        <StudyText {...task.prompt} />
      </p>
      {slider ? (
        <>
          <strong>
            <StudyText {...active.label} />
          </strong>
          <input
            aria-labelledby={name}
            type="range"
            min="0"
            max={task.options.length - 1}
            value={index}
            aria-valuetext={
              language === "zh" ? active.label.zh : active.label.en
            }
            onChange={(e) => setIndex(e.currentTarget.valueAsNumber)}
          />
        </>
      ) : (
        <div className="option-list" role="radiogroup" aria-labelledby={name}>
          {task.options.map((o, i) => (
            <label className="list-row" key={i}>
              <input
                type="radio"
                name={name}
                checked={i === index}
                onChange={() => setIndex(i)}
              />
              <b>{String.fromCharCode(65 + i)}</b>
              <span>
                <StudyText {...o.label} />
              </span>
            </label>
          ))}
        </div>
      )}
      <div className="guide-response" role="status" tabIndex={0}>
        {active ? (
          <div key={index} className="motion-fade">
            {!slider && (
              <b>
                {task.correct === index
                  ? t("Correct", "回答正确")
                  : t("Think again", "再想一想")}{" "}
                ·{" "}
              </b>
            )}
            <StudyText
              en={active.feedback.en.replace(/^(?:Correct|Incorrect):\s*/i, "")}
              zh={active.feedback.zh.replace(/^(?:正确|错误)[：:]\s*/, "")}
            />
          </div>
        ) : (
          t(
            "Choose an answer to check your reasoning.",
            "选择一项，核对你的思路。",
          )
        )}
      </div>
    </section>
  );
}

export function GuideLesson({ guide }: { guide: StudyGuide }) {
  const { t } = useLanguage();
  return (
    <div className="guided-lesson">
      {guide.class_case && (
        <>
          <h3>{t("From class", "课堂案例")}</h3>
          <p>
            <StudyText {...guide.class_case} />
          </p>
        </>
      )}
      {guide.scenario && (
        <>
          <h3>
            {t("Worked example", "案例讲解")} <small>AI</small>
          </h3>
          <p>
            <StudyText {...guide.scenario} />
          </p>
        </>
      )}
      {guide.reasoning && (
        <p>
          <StudyText {...guide.reasoning} />
        </p>
      )}
      {guide.supplement?.map((p, i) => (
        <div key={i}>
          <h3>
            <StudyText en={p.title} zh={p.title_zh} />
          </h3>
          <p>
            <StudyText en={p.meaning} zh={p.meaning_zh} />
          </p>
          {p.example && (
            <p>
              <StudyText en={p.example} zh={p.example_zh} />
            </p>
          )}
        </div>
      ))}
      {guide.exercise && <Exercise task={guide.exercise} />}
    </div>
  );
}
