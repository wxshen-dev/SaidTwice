import { Tabs } from "./design/Tabs";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { api, type DisplayLanguage } from "../api";

type Preference = {
  language: DisplayLanguage;
  saving: boolean;
  error: string;
  change: (mode: DisplayLanguage) => Promise<void>;
};

const LanguageContext = createContext<Preference | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<DisplayLanguage>("en");
  const [saving, setSaving] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    api
      .settings()
      .then((data) => {
        if (current) setLanguage(data.display_language);
      })
      .catch(() => {
        if (current)
          setError("Couldn’t load your language. Choose again to save.");
      })
      .finally(() => {
        if (current) setSaving(false);
      });
    return () => {
      current = false;
    };
  }, []);
  useEffect(() => {
    document.documentElement.lang = language === "zh" ? "zh-CN" : "en";
  }, [language]);
  async function change(mode: DisplayLanguage) {
    setSaving(true);
    setError("");
    try {
      const saved = await api.setLanguage(mode);
      setLanguage(saved.display_language);
    } catch {
      setError(
        language === "zh"
          ? "保存失败，请重试。"
          : "Couldn’t save language. Try again.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <LanguageContext.Provider value={{ language, saving, error, change }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const state = useContext(LanguageContext);
  if (!state) throw new Error("LanguageProvider missing");
  return {
    ...state,
    t: (english: string, chinese: string) =>
      state.language === "zh" ? chinese : english,
  };
}

export function StudyText({
  en,
  zh,
  inlineClassName,
}: {
  en?: string | null;
  zh?: string | null;
  inlineClassName?: string;
}) {
  const { language } = useLanguage();
  if (!en && !zh) return null;
  const text = (value: string) =>
    inlineClassName ? <span className={inlineClassName}>{value}</span> : value;
  if (language === "zh" && zh) return <span lang="zh-CN">{text(zh)}</span>;
  return (
    <>
      {en && <span lang="en">{text(en)}</span>}
      {zh && (!en || language === "bilingual") && (
        <span lang="zh-CN" className="study-translation">
          {text(zh)}
        </span>
      )}
    </>
  );
}

export function LanguageModes({
  compact = false,
  className = "",
}: {
  compact?: boolean;
  className?: string;
}) {
  const { language, change, saving, error, t } = useLanguage();
  return (
    <Tabs
      className={`language-modes ${className}`}
      data-compact={compact || undefined}
      aria-busy={saving}
      role="group"
      aria-label={t("Language", "语言")}
    >
      {(
        [
          ["en", "English"],
          ["bilingual", "English + 中文"],
          ["zh", "中文"],
        ] as const
      ).map(([value, label]) => (
        <button
          key={value}
          aria-pressed={language === value}
          disabled={saving}
          onClick={async (event) => {
            if (language === value && !error) return;
            const button = event.currentTarget;
            await change(value);
            requestAnimationFrame(() => {
              if (
                button.isConnected &&
                document.activeElement === document.body
              )
                button.focus({ preventScroll: true });
            });
          }}
        >
          {label}
        </button>
      ))}
    </Tabs>
  );
}
