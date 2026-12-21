import type { ComponentProps } from "react";

// Position the surface relative to its own invoker. Native popovers provide
// outside-click dismissal, Escape and the relationship with popoverTarget.
type Props = Omit<ComponentProps<"div">, "popover"> & {
  variant?: "menu" | "name";
};

export function PaperPopover({
  variant = "menu",
  className = "",
  ...props
}: Props) {
  return (
    <div
      {...props}
      popover="auto"
      data-paper-menu={variant === "menu" || undefined}
      className={variant === "name" ? `name-popover ${className}` : className}
    />
  );
}
