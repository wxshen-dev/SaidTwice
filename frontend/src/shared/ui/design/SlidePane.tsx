import { useSlideContent } from "./useSlideContent";
import { useMemo, useRef, type ReactNode } from "react";

// Keep the last page and its original edge while an in-place pane retreats.
// Reopening reverses the same CSS transition, even during a camera change.
export function SlidePane({
  children,
  side,
  label,
  className,
}: {
  children: ReactNode;
  side: "left" | "right";
  label: string;
  className: string;
}) {
  const pane = useRef<HTMLElement>(null);
  const current = useMemo(
    () => (children == null ? null : { children, side }),
    [children, side],
  );
  const page = useSlideContent(pane, current, "translate");
  if (!page) return null;
  return (
    <aside
      className={className}
      aria-label={label}
      ref={pane}
      inert={!current}
      data-slide-pane={page.side}
    >
      {page.children}
    </aside>
  );
}
