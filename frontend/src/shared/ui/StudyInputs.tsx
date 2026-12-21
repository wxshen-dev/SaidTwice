import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useLanguage } from "./Language";
import { studyAI, type InputSource, type Provider } from "../api/studyAI";
import { X } from "lucide-react";
import "./study-inputs.css";

export function StudyDialog({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const element = useRef<HTMLDialogElement>(null);
  const { t } = useLanguage();
  // Close while the dialog is still attached so the browser can restore focus.
  useLayoutEffect(() => {
    const node = element.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={element}
      className="study-dialog motion-fade"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button className="button icon-only quiet" onClick={onClose} aria-label={t("Close", "关闭")}>
          <X size={16} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function CliSelect({
  value,
  onChange,
}: {
  value: Provider;
  onChange: (p: Provider) => void;
}) {
  const { t } = useLanguage();
  return (
    <select
      aria-label={t("AI provider", "模型工具")}
      value={value}
      onChange={(e) => onChange(e.target.value as Provider)}
    >
      <option value="codex_cli">Codex CLI</option>
      <option value="claude_cli">Claude Code</option>
    </select>
  );
}
export function useConfirmSend() {
  const { t } = useLanguage();
  return (provider: Provider, scope: string) =>
    window.confirm(
      t(
        "I have permission to use AI and share this content. This is not a restricted assessment.",
        "我已获准使用 AI 和分享这些内容，且当前不属于受限考核。",
      ) +
        "\n\n" +
        scope +
        "\n\n" +
        t("Send once via ", "确认仅发送一次给 ") +
        (provider === "codex_cli"
          ? "Codex CLI (OpenAI)"
          : "Claude Code (Anthropic)") +
        t("? This may use cloud account quota.", "？可能消耗云端账号额度。"),
    );
}
export function SourcePicker({
  course,
  selected,
  change,
}: {
  course: number;
  selected: number[];
  change: (ids: number[]) => void;
}) {
  const { t } = useLanguage();
  const [rows, setRows] = useState<InputSource[]>([]),
    [offset, setOffset] = useState(0),
    [more, setMore] = useState(false),
    [search, setSearch] = useState(""),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setRows([]);
    setError("");
    studyAI
      .sources(course, offset)
      .then((r) => {
        if (active) {
          setRows(r.items);
          setMore(r.more);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [course, offset]);
  const [full, setFull] = useState("");
  const filtered = rows.filter((r) =>
    r.title.toLowerCase().includes(search.toLowerCase()),
  );
  const all =
    filtered.length > 0 && filtered.every((r) => selected.includes(r.id));
  return (
    <div className="study-picker">
      <div className="study-row">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("Find on this page", "搜索本页资料")}
        />
        <button
          className="button"
          disabled={!filtered.length}
          onClick={() =>
            change(
              all
                ? selected.filter((id) => !filtered.some((r) => r.id === id))
                : [...new Set([...selected, ...filtered.map((r) => r.id)])],
            )
          }
        >
          {all ? t("Clear page", "取消本页") : t("Select page", "选择本页")}
        </button>
        <small>{selected.length} / 150</small>
      </div>
      <div className="study-choices">
        {filtered.map((r) => (
          <label
            key={r.id}
            title={r.title}
            onFocus={() => setFull(r.title)}
            onClick={() => setFull(r.title)}
          >
            <input
              type="checkbox"
              checked={selected.includes(r.id)}
              onChange={(e) =>
                change(
                  e.target.checked
                    ? [...selected, r.id]
                    : selected.filter((id) => id !== r.id),
                )
              }
            />
            <span>{r.title}</span>
          </label>
        ))}
        {!filtered.length && (
          <p>
            {error ||
              t("No matching readable sources.", "没有匹配的可读资料。")}
          </p>
        )}
      </div>
      <p className="source-name" aria-live="polite">
        {full ||
          (selected.length > 150
            ? t("Select up to 150 sources.", "最多选择 150 份资料。")
            : "")}
      </p>
      {(offset > 0 || more) && (
        <div className="study-row">
          <button className="button" disabled={!offset} onClick={() => setOffset(offset - 100)}>
            {t("Previous", "上一页")}
          </button>
          <button className="button" disabled={!more} onClick={() => setOffset(offset + 100)}>
            {t("Next", "下一页")}
          </button>
        </div>
      )}
    </div>
  );
}
