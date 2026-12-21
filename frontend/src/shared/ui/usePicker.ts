import { afterPopoverExit } from "./dismiss";
import { useRef, type HTMLAttributes, type KeyboardEvent } from "react";

export function moveMenuFocus(event: KeyboardEvent<HTMLElement>) {
  const { key, currentTarget, target } = event;
  if (
    event.nativeEvent.isComposing ||
    !["Home", "End", "ArrowDown", "ArrowUp"].includes(key)
  )
    return;
  if ((key === "Home" || key === "End") && target instanceof HTMLInputElement)
    return;
  const buttons = Array.from(
    currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"),
  );
  if (!buttons.length) return;
  event.preventDefault();
  const index = buttons.findIndex((button) => button === target);
  const next =
    key === "Home"
      ? 0
      : key === "End"
        ? buttons.length - 1
        : key === "ArrowDown"
          ? index + 1
          : Math.max(0, index) - 1;
  buttons.at(next % buttons.length)?.focus();
}

// Native popovers provide light dismissal. A selection restores its trigger.
export function usePicker(id: string, onClosed?: () => void) {
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  function close(select?: () => void) {
    const menu = panel.current;
    if (!menu?.matches(":popover-open")) return;
    menu.hidePopover();
    if (select) afterPopoverExit(menu, select);
    trigger.current?.focus({ preventScroll: true });
  }
  const navigation: HTMLAttributes<HTMLDivElement> = {
    onToggle(event) {
      if (event.newState === "closed") {
        if (onClosed) afterPopoverExit(event.currentTarget, onClosed);
        return;
      }
      const menu = event.currentTarget;
      (
        menu.querySelector<HTMLElement>("input,button[aria-pressed=true]") ??
        menu.querySelector<HTMLButtonElement>("button:enabled")
      )?.focus();
    },
    onKeyDown(event) {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
      } else moveMenuFocus(event);
    },
  };
  return {
    trigger: { ref: trigger, popoverTarget: id },
    panel: {
      ref: panel,
      id,
      role: "group",
      ...navigation,
    },
    close,
  };
}
