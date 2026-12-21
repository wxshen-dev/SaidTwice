import type { HTMLAttributes, KeyboardEvent } from "react";

function navigate(event: KeyboardEvent<HTMLElement>) {
  if (
    event.altKey ||
    event.metaKey ||
    event.ctrlKey ||
    event.nativeEvent.isComposing
  )
    return;
  const { key, currentTarget, target } = event;
  if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(key)) return;
  const choices = Array.from(
    currentTarget.querySelectorAll<HTMLButtonElement>(
      "button:is([aria-pressed], [role=tab]):enabled",
    ),
  );
  const current = choices.findIndex((button) => button === target);
  if (current < 0) return;
  event.preventDefault();
  const next =
    key === "Home"
      ? 0
      : key === "End"
        ? choices.length - 1
        : (current + (key === "ArrowRight" ? 1 : -1) + choices.length) %
          choices.length;
  const button = choices[next];
  button.focus({ preventScroll: true });
  if (current !== next) button.click();
}

type Props = Omit<HTMLAttributes<HTMLElement>, "onKeyDown"> & {
  as?: "div" | "nav" | "header";
};

// Preserve the page's landmark and distinguish tab panels from view filters.
export function Tabs({ as: Group = "div", className, ...props }: Props) {
  return (
    <Group
      {...props}
      className={`control-tabs ${className ?? ""}`}
      onKeyDown={navigate}
    />
  );
}
