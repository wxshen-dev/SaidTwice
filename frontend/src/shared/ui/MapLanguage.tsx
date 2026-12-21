import { Feedback } from "./design/Information";
import {
  createContext,
  useContext,
  useState,
  useEffect,
  type ReactNode,
} from "react";
import { studyAI, type Translations } from "../api/studyAI";
import { useLanguage, StudyText } from "./Language";

const MapContext = createContext<{ texts: Translations; refresh: () => void }>({
  texts: {},
  refresh: () => {},
});
export function MapLanguage({
  course,
  graph,
  children,
}: {
  course?: number;
  graph: boolean;
  children: ReactNode;
}) {
  const [data, setData] = useState<{ course: number; texts: Translations }>();
  const [failed, setFailed] = useState(false);
  const [revision, reload] = useState(0);
  const { t } = useLanguage();
  useEffect(() => {
    let active = true;
    setFailed(false);
    if (course)
      studyAI
        .labels(course, graph)
        .then((texts) => {
          if (active) setData({ course, texts });
        })
        .catch(() => {
          if (active) setFailed(true);
        });
    return () => {
      active = false;
    };
  }, [course, graph, revision]);
  const refresh = () => reload((n) => n + 1);
  return (
    <MapContext.Provider
      value={{
        texts: data && data.course === course ? data.texts : {},
        refresh,
      }}
    >
      {failed && (
        <Feedback tone="error">
          {t("Couldn’t load translations.", "译文加载失败。")}{" "}
          <button className="button" onClick={refresh}>{t("Retry", "重试")}</button>
        </Feedback>
      )}
      {children}
    </MapContext.Provider>
  );
}

// Only resolve exact saved learning text. A manual change invalidates the old translation.
// Never pass source excerpts, document names, transcripts or student answers here.
export function useMapText(detail?: Translations) {
  const { texts, refresh } = useContext(MapContext);
  const { language } = useLanguage();
  function pair(text: string) {
    const entry =
      detail && Object.hasOwn(detail, text)
        ? detail[text]
        : Object.hasOwn(texts, text)
          ? texts[text]
          : null;
    return { en: entry?.en || text, zh: entry?.zh || (entry?.en ? text : "") };
  }
  function label(value?: string | null, compact = false) {
    if (!value) return "";
    const { en, zh } = pair(value);
    if (!zh || zh === en) return en;
    if (language === "zh") return zh;
    return language === "bilingual" && !compact ? en + " · " + zh : en;
  }
  function prose(value?: string | null) {
    if (!value) return null;
    const { en, zh } = pair(value);
    return zh && en !== zh ? <StudyText en={en} zh={zh} /> : value;
  }
  return { label, prose, pair, texts, refresh };
}
