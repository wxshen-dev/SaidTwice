import { useSlideContent } from "./useSlideContent";
import { useLayoutEffect, useRef, type RefObject, type ReactNode } from "react";

// Keep the children in flow against the moving bottom edge. This makes the
// last item and the next group move together, even when a click reverses it.
export function SlideRegion({
  id,
  ref,
  open,
  children,
}: {
  id?: string;
  ref?: RefObject<HTMLDivElement | null>;
  open: boolean;
  children: ReactNode;
}) {
  const local = useRef<HTMLDivElement>(null);
  const region = ref ?? local;
  useLayoutEffect(() => {
    const box = region.current!;
    if (!open) return;
    const content = box.firstElementChild as HTMLElement;
    const measure = () => {
      box.style.setProperty("--region-height", content.offsetHeight + "px");
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [open, region]);

  return (
    <div
      ref={region}
      id={id}
      className="slide-region"
      inert={!open}
      aria-hidden={!open}
    >
      <div>{children}</div>
    </div>
  );
}

// For optional content such as the current citation in the question editor.
export function SlideSlot({ children }: { children: ReactNode }) {
  const region = useRef<HTMLDivElement>(null);
  const content = useSlideContent(region, children, "height");
  return (
    <SlideRegion ref={region} open={children != null}>
      {content}
    </SlideRegion>
  );
}
