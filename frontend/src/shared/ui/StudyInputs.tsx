import { usePageTurn } from "./usePageTurn";
import { Pager } from "./design/Reading";
import { useLayerClose } from "./dismiss";
import { PaperLayer } from "./design/PaperLayer";
import { useConfirmation } from "./design/Confirmation";
import { SearchField, Select } from "./design/Fields";
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { useLanguage } from "./Language";
import { studyAI, type InputSource, type Provider } from "../api/studyAI";
import { X } from "lucide-react";
import "./study-inputs.css";

export function StudyDialog({
  ref,
  title,
  children,
  kind = "dialog",
  busy = false,
  onClose,
}: {
  ref?: RefObject<HTMLDialogElement | null>;
  title: string;
  busy?: boolean;
  kind?: "dialog" | "sheet" | "confirm";
  children: ReactNode;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const layer = useLayerClose(onClose, ref);
  return (
    <PaperLayer
      ref={layer.ref}
      kind={kind}
      className="study-dialog"
      aria-label={title}
      onDismiss={() => {
        if (!busy) layer.close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button
          className="button icon-only quiet"
          type="button"
          onClick={layer.close}
          disabled={busy}
          aria-label={t("Close", "关闭")}
        >
          <X className="icon-tool" />
        </button>
      </header>
      {children}
    </PaperLayer>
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
    <Select
      aria-label={t("AI provider", "模型工具")}
      value={value}
      onChange={(e) => onChange(e.target.value as Provider)}
    >
      <option value="codex_cli">Codex CLI</option>
      <option value="claude_cli">Claude Code</option>
    </Select>
  );
}
export function useConfirmSend() {
  const { t } = useLanguage();
  const ask = useConfirmation();
  return (provider: Provider, scope: string) =>
    ask({
      title: t("Authorize one request?", "授权本次请求？"),
      action: t("Authorize once", "仅授权一次"),
      message:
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
    });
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
  const pageTurn = usePageTurn(offset);
  const filtered = rows.filter((r) =>
    r.title.toLowerCase().includes(search.toLowerCase()),
  );
  const all =
    filtered.length > 0 && filtered.every((r) => selected.includes(r.id));
  return (
    <div className="study-picker">
      <div className="study-row">
        <SearchField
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
      <div key={offset} className={"study-choices row-list " + pageTurn}>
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
      <Pager
        offset={offset}
        limit={100}
        more={more}
        length={rows.length}
        onMove={setOffset}
      />
    </div>
  );
}
