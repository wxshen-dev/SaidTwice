import { useLanguage } from "../../shared/ui/Language";
import type { Lesson, Topic } from "../../shared/api/checks";

// In bilingual mode prompts stay in English, coaching and feedback use Chinese.
export function useLessonText() {
  const { language, t } = useLanguage();
  const localize = (en: string, zh: string) => (language === "en" ? en : zh);
  const name = (n: Topic) => t(n.name.en, n.name.zh);
  const day = (l: Lesson) =>
    l.day === "course"
      ? localize("Course", "课程")
      : l.day.slice(5).replace("-", "/");
  return { day, localize, name, t, bilingual: language === "bilingual" };
}
