import { useState, useEffect, useRef } from "react";
import type { TranscriptSegment } from "../../shared/api";
import { useLanguage } from "../../shared/ui/Language";

type Translator = {
  translate: (text: string) => Promise<string>;
  destroy: () => void;
};
type BrowserAI = {
  Translator?: {
    create: (languages: {
      sourceLanguage: string;
      targetLanguage: string;
    }) => Promise<Translator>;
  };
};

export function useCaptions(segments: TranscriptSegment[], session?: number) {
  const { t } = useLanguage();
  const [translator, setTranslator] = useState<Translator | null>(null),
    [pending, setPending] = useState(false);
  const [translations, setTranslations] = useState<Record<number, string>>({}),
    [issue, setIssue] = useState("");
  const run = useRef(0);
  useEffect(() => {
    setTranslations({});
    setIssue("");
    setTranslator(null);
    setPending(false);
    return () => {
      run.current++;
    };
  }, [session]);
  useEffect(() => () => translator?.destroy(), [translator]);
  async function toggle() {
    if (translator) {
      // Keep this session’s translated lines available for the closing slide.
      // The session effect above clears them when the transcript changes.
      setTranslator(null);
      return;
    }
    const current = run.current;
    setPending(true);
    setIssue("");
    try {
      const factory = (window as BrowserAI).Translator;
      if (!factory) throw Error();
      const instance = await factory.create({
        sourceLanguage: "en",
        targetLanguage: "zh",
      });
      if (run.current === current) setTranslator(instance);
      else instance.destroy();
    } catch {
      if (run.current === current)
        setIssue(
          t(
            "On-device translation unavailable. Check browser support and language packs.",
            "本地翻译不可用，请检查浏览器和语言包。",
          ),
        );
    } finally {
      if (run.current === current) setPending(false);
    }
  }
  useEffect(() => {
    if (!translator) return;
    let active = true;
    const segment = [...segments].reverse().find((s) => !translations[s.id]);
    if (!segment) return;
    translator
      .translate(segment.text)
      .then((text) => {
        if (active)
          setTranslations((old) =>
            Object.fromEntries(
              segments.map((s) => [
                s.id,
                s.id === segment.id ? text : old[s.id],
              ]),
            ),
          );
      })
      .catch(() => {
        if (active) {
          setIssue(t("Translation stopped.", "翻译已停止。"));
          setTranslator(null);
        }
      });
    return () => {
      active = false;
    };
  }, [translator, segments, translations]);
  return { translations, issue, pending, toggle, enabled: !!translator };
}
