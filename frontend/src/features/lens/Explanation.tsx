import { useSlideContent } from "../../shared/ui/design/useSlideContent";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { BookOpen, Mic, FileText, Pencil, Lightbulb, Info } from "lucide-react";
import { useLanguage } from "../../shared/ui/Language";
import type { Part, Passage } from "../../shared/api/officeHours";
import { anchor, prompts, type Focus, type Turn } from "./conversation";

const cell = (s: string) =>
  s
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((x) => x.trim());
function inline(s: string) {
  return s
    .split(/(\*\*[^*]+\*\*)/g)
    .map((bit, i) =>
      bit.startsWith("**") && bit.endsWith("**") ? (
        <strong key={i}>{bit.slice(2, -2)}</strong>
      ) : (
        bit.replaceAll("**", "")
      ),
    );
}
// Render a small, safe subset of rich text. Never insert model-provided HTML or links.
function body(text: string) {
  const blocks: ReactNode[] = [];
  const lines = text.split("\n").map((s) => s.trim());
  for (let i = 0; i < lines.length;) {
    const s = lines[i],
      key = i;
    i++;
    if (!s) continue;
    if (s.includes("|") && /^\|?[\s:-]+\|[\s|:-]+$/.test(lines[i] || "")) {
      const heads = cell(s);
      i++;
      const rows = [];
      while (lines[i]?.includes("|")) rows.push(cell(lines[i++]));
      blocks.push(
        <div key={key} className="oh-table" tabIndex={0}>
          <table>
            <thead>
              <tr>
                {heads.map((v, j) => (
                  <th key={j}>{inline(v)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, j) => (
                <tr key={j}>
                  {r.map((v, m) => (
                    <td key={m}>{inline(v)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const marker = /^(?:[-*•]|\d+[.)])\s+/;
    if (marker.test(s)) {
      const list = [s];
      while (marker.test(lines[i] || "")) list.push(lines[i++]);
      const Tag = /^\d/.test(s) ? "ol" : "ul";
      blocks.push(
        <Tag key={key}>
          {list.map((v, j) => (
            <li key={j}>{inline(v.replace(marker, ""))}</li>
          ))}
        </Tag>,
      );
      continue;
    }
    if (s.startsWith(">"))
      blocks.push(<blockquote key={key}>{inline(s.slice(1))}</blockquote>);
    else blocks.push(<p key={key}>{inline(s.replace(/^#+\s*/, ""))}</p>);
  }
  return blocks;
}
const icons = {
  reading: BookOpen,
  class: Mic,
  material: FileText,
  explain: Lightbulb,
  method: Lightbulb,
  limits: Info,
  example: Pencil,
};
export function Explanation({
  part,
  row,
  onSource,
  onFocus,
  selectable,
}: {
  part: Part;
  row: Turn;
  onSource: (s: Passage) => void;
  onFocus: (x: Focus, q: string) => void;
  selectable: boolean;
}) {
  const { t } = useLanguage();
  const Icon = icons[part.kind];
  const labels = {
    reading: t("Author’s view", "文章观点"),
    class: t("Class discussion", "课堂依据"),
    material: t("Course material", "课程资料"),
    explain: t("AI interpretation", "AI 分析"),
    method: t("AI explanation", "AI 补充讲解"),
    limits: t("Evidence limit", "资料边界"),
    example: t("AI illustration", "AI 假设案例"),
  };
  const sources = part.sources
    .map((k) => row.sources.find((s) => s.id === k))
    .filter((s): s is Passage => Boolean(s));
  return (
    <section className="oh-part" data-kind={part.kind}>
      <div className="oh-label">
        <Icon className="icon-inline" aria-hidden />
        {labels[part.kind]}
      </div>
      {part.heading && <h3>{inline(part.heading)}</h3>}
      <div
        className="oh-prose"
        data-turn={row.id}
        data-refs={part.sources.join(" ")}
        tabIndex={selectable ? 0 : undefined}
        aria-keyshortcuts="Alt+Enter"
        onKeyDown={(e) => {
          if (selectable && e.altKey && e.key === "Enter") {
            const selection = window.getSelection();
            const text =
              (selection &&
                e.currentTarget.contains(selection.anchorNode) &&
                selection.toString().trim()) ||
              e.currentTarget.innerText;
            if (text.length > 600) {
              selection?.selectAllChildren(e.currentTarget);
              return;
            }
            onFocus({ text, refs: part.sources, turn: row.id }, prompts(t)[0]);
          }
        }}
      >
        {body(part.text)}
      </div>
      {sources.length > 0 && (
        <div className="oh-refs">
          {part.kind === "explain" && (
            <small>{t("Based on", "推论依据")}</small>
          )}
          {sources.map((s, i) => (
            <button
              className="text-action"
              key={s.id}
              type="button"
              title={s.title}
              onClick={() => onSource(s)}
            >
              {s.time ? "" : s.name + " · "}
              {anchor(s, t)}
              {sources.some(
                (v, j) =>
                  i !== j &&
                  v.material === s.material &&
                  anchor(s, t) === anchor(v, t),
              )
                ? " · " + (i + 1)
                : ""}{" "}
              ↗
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export function SelectionMenu({
  onFocus,
  active,
}: {
  active: boolean;
  onFocus: (x: Focus, q: string) => void;
}) {
  const { t } = useLanguage();
  const menu = useRef<HTMLDivElement>(null);
  const [selection, set] = useState<{
    x: number;
    y: number;
    value: Focus;
  } | null>(null);
  const sel = useSlideContent(menu, selection, "translate");
  useEffect(() => {
    if (!active) {
      set(null);
      return;
    }
    let timer = 0;
    const hide = () => set(null);
    function show() {
      const selection = window.getSelection();
      if (!selection || !selection.rangeCount || selection.isCollapsed)
        return hide();
      const r = selection.getRangeAt(0);
      const root =
        r.startContainer.parentElement?.closest<HTMLElement>(".oh-prose");
      if (!root?.contains(r.endContainer) || !root.dataset.turn) return hide();
      const text = selection.toString().trim();
      if (!text) return hide();
      const box = r.getBoundingClientRect();
      set({
        x: Math.max(8, Math.min(box.left, innerWidth - 298)),
        y: Math.max(
          8,
          Math.min(
            box.top > 68 ? box.top - 56 : box.bottom + 6,
            innerHeight - 64,
          ),
        ),
        value: {
          turn: root.dataset.turn,
          refs: root.dataset.refs?.split(" ").filter(Boolean) ?? [],
          text,
        },
      });
    }
    function update() {
      clearTimeout(timer);
      timer = window.setTimeout(show, 100);
    }
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") {
        hide();
        window.getSelection()?.removeAllRanges();
      }
    }
    document.addEventListener("selectionchange", update);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("selectionchange", update);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, [active]);
  if (!sel) return null;
  return (
    <div
      ref={menu}
      inert={!selection}
      data-slide-menu=""
      className="oh-select"
      role="group"
      aria-label={t("Ask about selection", "针对选文追问")}
      style={{ left: sel.x, top: sel.y }}
      onMouseDown={(e) => e.preventDefault()}
    >
      {sel.value.text.length > 600
        ? t("Select up to 600 characters.", "请选取 600 字以内的内容。")
        : [
            t("Explain", "这句没懂"),
            t("Example", "举个例子"),
            t("Why?", "为什么"),
          ].map((s, i) => (
            <button
              className="button compact"
              key={s}
              onClick={() => {
                onFocus(sel.value, prompts(t)[i]);
                set(null);
                window.getSelection()?.removeAllRanges();
              }}
            >
              {s}
            </button>
          ))}
    </div>
  );
}
