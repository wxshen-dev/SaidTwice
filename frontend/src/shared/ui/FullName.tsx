import { useId, useLayoutEffect, useRef, useState } from "react";
import { useLanguage } from "./Language";
import { Info, X } from "lucide-react";

// For the selected name in a constrained header, never one observer per row.
export function FullName({
  name,
  display = name,
}: {
  name: string;
  display?: string;
}) {
  const { t } = useLanguage();
  const id = useId();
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
  }, [display]);

  return (
    <div className="full-name">
      <strong ref={label} title={name}>
        {display}
      </strong>
      {(clipped || name !== display) && (
        <>
          <button
            className="button compact icon-only quiet"
            type="button"
            popoverTarget={id}
            aria-label={t("Show full name", "查看全名")}
          >
            <Info size={15} aria-hidden />
          </button>
          <div id={id} popover="auto" className="name-popover">
            <button
              className="button compact icon-only quiet"
              type="button"
              popoverTarget={id}
              popoverTargetAction="hide"
              aria-label={t("Close full name", "关闭全名")}
            >
              <X size={16} aria-hidden />
            </button>
            {name}
          </div>
        </>
      )}
    </div>
  );
}
