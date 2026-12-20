import type { Levels, Status } from "../api/checks";
import { useLanguage } from "./Language";
import "./check-levels.css";

export function CheckLevels({ levels = {} }: { levels?: Levels }) {
  const { language } = useLanguage();
  const t = (en: string, zh: string) => (language === "en" ? en : zh);
  const labels: Record<Status, string> = {
    once: t("Correct once", "答对一次"),
    due: t("Due now", "今天回看"),
    retry: t("Try again", "需追练"),
    help: t("With help", "看过提示"),
    unsure: t("Unsure", "还不确定"),
    corrected: t("Corrected", "已纠正"),
    reviewed: t("Review passed", "复练通过"),
  };
  const status = (value?: Status) =>
    value ? labels[value] : t("Not checked", "未检验");
  return (
    <dl className="check-levels">
      <div>
        <dt>{t("Definition", "基础定义")}</dt>
        <dd>{status(levels.definition)}</dd>
      </div>
      <div>
        <dt>{t("Distinction", "概念区分")}</dt>
        <dd>{status(levels.distinction)}</dd>
      </div>
      <div>
        <dt>{t("Application", "灵活应用")}</dt>
        <dd>Exam Prep</dd>
      </div>
    </dl>
  );
}
