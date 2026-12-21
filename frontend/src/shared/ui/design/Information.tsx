import type { HTMLAttributes, ReactNode } from "react";

type Tone =
  "neutral" | "success" | "attention" | "error" | "source" | "example";

export function Badge({
  children,
  tone = "neutral",
  className = "",
}: {
  children: ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return (
    <span className={`paper-badge ${className}`} data-tone={tone}>
      {children}
    </span>
  );
}

type TextProps = HTMLAttributes<HTMLElement> & {
  as?: "p" | "div" | "span" | "small" | "section" | "aside";
};

// Keep local actions, live announcements and the reading order together.
export function Feedback({
  as: Element = "div",
  tone = "neutral",
  className = "",
  ...props
}: TextProps & {
  tone?: "neutral" | "error" | "success" | "loading" | "warning";
}) {
  return (
    <Element
      {...props}
      role={tone === "error" ? "alert" : "status"}
      className={`feedback ${className}`}
      data-tone={tone}
    />
  );
}

export function EmptyState({
  as: Element = "section",
  className = "",
  variant = "page",
  ...props
}: TextProps & { variant?: "page" | "search" | "inline" }) {
  return (
    <Element
      {...props}
      className={`empty-view ${className}`}
      data-empty={variant}
    />
  );
}
