import { useRef, type HTMLAttributes } from "react";

// Both agenda and term filters are native popovers with a single selected button.
export function usePicker(id: string, onClosed?: () => void) {
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  function close() {
    panel.current?.hidePopover();
    trigger.current?.focus({ preventScroll: true });
  }
  const navigation: HTMLAttributes<HTMLDivElement> = {
    onToggle(event) {
      if (event.newState === "closed") {
        onClosed?.();
        return;
      }
      event.currentTarget
        .querySelector<HTMLElement>("input,button[aria-pressed=true]")
        ?.focus();
    },
    onKeyDown(event) {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      const buttons = Array.from(
        event.currentTarget.querySelectorAll("button"),
      );
      const index = buttons.findIndex((button) => button === event.target);
      const next =
        event.key === "ArrowDown" ? index + 1 : Math.max(index, 0) - 1;
      buttons.at(next % buttons.length)?.focus();
    },
  };
  return {
    trigger: { ref: trigger, popoverTarget: id },
    panel: {
      ref: panel,
      id,
      popover: "auto" as const,
      role: "group",
      ...navigation,
    },
    close,
  };
}
