import { useRef, type RefObject } from "react";

// Use the browser's actual timeline. No transition is created with reduced
// motion. Switching preferences during an exit cancels the finished promise.
function afterExit(element: HTMLElement, action: () => void) {
  const transitions = element.getAnimations().filter(
    (a) => a instanceof CSSTransition &&
      ["translate", "opacity", "clip-path", "display", "overlay"].includes(a.transitionProperty),
  );
  if (!transitions.length) return action();
  return Promise.allSettled(transitions.map((a) => a.finished)).then(() => {
    if (element.isConnected) action();
  });
}

// Native dismissal changes :popover-open before the surface leaves the top
// layer. A new opening supersedes the previous close, even on a rapid retoggle.
export function afterPopoverExit(menu: HTMLElement, action: () => void) {
  const cancel = new AbortController();
  menu.addEventListener("beforetoggle", () => cancel.abort(), {
    once: true,
    signal: cancel.signal,
  });
  void afterExit(menu, () => {
    if (cancel.signal.aborted) return;
    cancel.abort();
    if (!menu.matches(":popover-open")) action();
  });
}

// Keep the modal and its focus boundary mounted until its exit finishes.
export async function dismiss(element: HTMLElement | null, close: () => void) {
  if (!element) return close();
  if (element.hasAttribute("data-closing")) return;
  element.setAttribute("data-closing", "");
  await afterExit(element, close);
}

// One path for Cancel, Escape, a completed save and actions that replace a layer.
export function useLayerClose(
  close: () => void,
  ref?: RefObject<HTMLDialogElement | null>,
) {
  const local = useRef<HTMLDialogElement>(null);
  const element = ref ?? local;
  const finish = (action: () => void) => dismiss(element.current, action);
  return { ref: element, close: () => finish(close), finish };
}
