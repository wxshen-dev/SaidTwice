import { useLayoutEffect, useState, type RefObject } from "react";

// Keep the last content through the CSS exit. Reopening cancels the release,
// and a change to reduced motion releases an already closing surface.
export function useSlideContent<T>(
  element: RefObject<HTMLElement | null>,
  content: T | null,
  property: "translate" | "height",
) {
  const [last, setLast] = useState(content);
  const open = content != null;
  if (open && content !== last) setLast(content);
  useLayoutEffect(() => {
    if (open || !element.current) return;
    const exit = element.current
      .getAnimations()
      .find(
        (a) => a instanceof CSSTransition && a.transitionProperty === property,
      );
    const release = () => setLast(null);
    if (!exit) {
      release();
      return;
    }
    exit.addEventListener("finish", release);
    exit.addEventListener("cancel", release);
    return () => {
      exit.removeEventListener("finish", release);
      exit.removeEventListener("cancel", release);
    };
  }, [element, open, property]);
  return content ?? last;
}
