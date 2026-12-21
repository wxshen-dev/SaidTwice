import { PaperPopover } from "./design/PaperPopover";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { useLanguage } from "./Language";
import { Info, X } from "lucide-react";

// Preserve the differentiating tail (version, date or part) even on narrow
// screens. Callers supply an existing semantic short name when available.
export function titleParts(value: string) {
  const title = value.replace(/\s+/gu, " ").trim();
  const glyphs = Array.from(title);
  const limit = /\p{Script=Han}/u.test(title) ? 22 : 44;
  if (glyphs.length <= limit) return [title];
  const end = glyphs.slice(-12).join("");
  const tail = end.match(/(?:\s+|[·|/])([^\s·|/]+)$/u)?.[1] ?? end;
  const start = glyphs.slice(0, limit - Array.from(tail).length).join("");
  const split = start.lastIndexOf(" ");
  return [split > start.length / 2 ? start.slice(0, split) : start, tail];
}

// Narrow rows may clip even a compact label. Move the distinguishing
// fragment ahead of shared text without changing the original title.
export function listTitles(items: readonly { title: string; name?: string }[]) {
  const names = items.map(({ name, title }) =>
    (name || title).replace(/\s+/gu, " ").trim(),
  );
  const groups = new Map<string, number[]>();
  names.forEach((name, i) => {
    const prefix = Array.from(name).slice(0, 12).join("");
    const group = groups.get(prefix);
    if (group) group.push(i);
    else groups.set(prefix, [i]);
  });

  const labels = names.map((name) => titleParts(name).join(" … "));
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const sameLabel = group.every((i) => names[i] === names[group[0]]);
    const rows = group.map((i) =>
      Array.from(sameLabel ? items[i].title : names[i]),
    );
    const [first] = rows;
    let start = 0;
    while (start < first.length && rows.every((row) => row[start] === first[start]))
      start++;
    let end = 0;
    while (rows.every((row) => row.length > start + end && row.at(-end - 1) === first.at(-end - 1)))
      end++;
    rows.forEach((row, index) => {
      const part = row.slice(start, row.length - end).join("").trim();
      if (!part) return;
      const i = group[index];
      const context = sameLabel
        ? names[i]
        : [...row.slice(0, start), ...row.slice(row.length - end)]
            .join("")
            .replace(/[\s·|/-]+$/u, "")
            .trim();
      labels[i] = titleParts(part + " · " + context).join(" … ");
    });
  }
  return labels;
}

// For the selected name in a constrained header, never one observer per row.
export function FullName({
  name,
  display = name,
  compact = false,
  as: Tag = "div",
}: {
  name: string;
  display?: string;
  compact?: boolean;
  as?: "div" | "h2" | "h3";
}) {
  const { t } = useLanguage();
  const id = useId();
  const [start, end] = compact ? titleParts(display) : [display];
  const label = useRef<HTMLElement>(null);
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const text = label.current!;
    const frame = text.parentElement!;
    const measure = () => setClipped(text.scrollWidth > frame.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [display, compact]);

  return (
    <Tag className="full-name" data-compact={compact || undefined}>
      <strong ref={label} title={name}>
        {start}
      </strong>
      {end && <span className="name-ending">… {end}</span>}
      {(clipped || end || name !== start) && (
        <>
          <button
            className="button compact icon-only quiet"
            type="button"
            popoverTarget={id}
            aria-label={t("Show full name", "查看全名")}
          >
            <Info className="icon-inline" aria-hidden />
          </button>
          <PaperPopover
            id={id}
            variant="name"
            role="group"
            aria-label={t("Full name", "全名")}
          >
            <button
              className="button compact icon-only quiet"
              type="button"
              popoverTarget={id}
              popoverTargetAction="hide"
              aria-label={t("Close full name", "关闭全名")}
            >
              <X className="icon-tool" aria-hidden />
            </button>
            {name}
          </PaperPopover>
        </>
      )}
    </Tag>
  );
}
