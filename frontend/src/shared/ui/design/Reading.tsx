import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLanguage } from "../Language";

export function ProgressMeter({
  value,
  total,
  label,
  compact = false,
}: {
  value: number;
  total: number;
  label: string;
  compact?: boolean;
}) {
  if (!total) return null;
  return (
    <span
      className="ink-meter"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={value}
      data-complete={value === total || undefined}
      data-compact={compact || undefined}
    >
      <span style={{ width: `${(100 * value) / total}%` }} />
    </span>
  );
}

// The feature supplies the real scale and meaning. An outline denotes an
// unverified lead. A read-only mark must never imply a student preference.
export function StarRating({
  value,
  total = value,
  outline = false,
  label,
  className = "",
}: {
  value: number;
  total?: number;
  outline?: boolean;
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={`review-stars ${className}`}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      title={label}
    >
      {Array.from({ length: total }, (_, i) => (
        <svg
          key={i}
          aria-hidden="true"
          viewBox="0 0 40 40"
          data-filled={(!outline && i < value) || undefined}
          data-empty={i >= value || undefined}
        >
          <path d="m19.9 3 5.5 10.9q5.6 1 12 1.3L28 24l2.6 12-11-6.1L8 36q.3-1.7 2.4-12.9L2 14.6l12.5-1.5Z" />
          <path d="M9 17l7-1 3-6m9 20 .5 2" />
        </svg>
      ))}
    </span>
  );
}

type PagerProps = {
  offset: number;
  limit: number;
  disabled?: boolean;
  persistent?: boolean;
  icons?: boolean;
  onMove: (offset: number) => void;
  className?: string;
  label?: string;
  showPages?: boolean;
} & (
  | { total: number; more?: never; length?: never }
  | { total?: never; more: boolean; length: number }
);

// Keep the range in small panes. Wider containers also offer a sliding
// window of page numbers without mounting a button for every result page.
export function Pager({
  offset,
  limit,
  total,
  onMove,
  className = "",
  label,
  showPages = false,
  disabled = false,
  persistent = false,
  icons = false,
  more,
  length,
}: PagerProps) {
  const { t } = useLanguage();
  // Some source indexes supply only the current batch and a continuation flag.
  const next = total === undefined ? more : offset + limit < total;
  if (!persistent && !offset && !next) return null;
  const end =
    total === undefined ? offset + length : Math.min(offset + limit, total);
  const range = end > offset ? `${offset + 1}–${end}` : "—";
  const button = icons ? "button icon-only quiet" : "button compact";
  const page = Math.floor(offset / limit);
  const count = total === undefined ? 0 : Math.ceil(total / limit);
  const start = Math.max(0, Math.min(count - 5, page - 2));
  return (
    <div
      className={`page-controls ${className}`}
      role="group"
      aria-label={label ?? t("Pages", "分页")}
    >
      <button
        type="button"
        className={button}
        aria-label={icons ? t("Previous page", "上一页") : undefined}
        disabled={disabled || !offset}
        onClick={() => onMove(Math.max(0, offset - limit))}
      >
        {icons ? (
          <ChevronLeft className="icon-tool" />
        ) : (
          t("Previous", "上一页")
        )}
      </button>
      <div className="page-window">
        <span className="range" aria-live="polite" aria-atomic="true">
          {total === undefined || !total
            ? range
            : showPages
              ? `${page + 1} / ${count}`
              : `${range}${t(" of ", " / ")}${total}`}
        </span>
        {count > 1 && (
          <div className="page-options">
            {Array.from({ length: Math.min(count, 5) }, (_, index) => {
              const target = start + index;
              const selected = target === page;
              return (
                <button
                  type="button"
                  key={target}
                  disabled={disabled}
                  aria-label={t(`Page ${target + 1}`, `第 ${target + 1} 页`)}
                  aria-current={selected ? "page" : undefined}
                  onClick={() => {
                    if (!selected) onMove(target * limit);
                  }}
                >
                  {target + 1}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <button
        type="button"
        className={button}
        aria-label={icons ? t("Next page", "下一页") : undefined}
        disabled={disabled || !next}
        onClick={() => onMove(offset + limit)}
      >
        {icons ? <ChevronRight className="icon-tool" /> : t("Next", "下一页")}
      </button>
    </div>
  );
}
