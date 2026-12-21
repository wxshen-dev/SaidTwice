import { Link, useNavigate } from "react-router";
import type { ComponentProps } from "react";
import { dismiss } from "../dismiss";

// Same-tab navigation replaces the layer. Modified clicks keep the original
// page and its dialog open, as they do for an ordinary link.
export function LayerLink(
  props: Pick<
    ComponentProps<typeof Link>,
    "to" | "className" | "children" | "aria-label"
  >,
) {
  const navigate = useNavigate();
  return (
    <Link
      {...props}
      onClick={(event) => {
        if (
          event.button !== 0 ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        const layer = event.currentTarget.closest("dialog");
        if (!layer) return;
        event.preventDefault();
        void dismiss(layer, () => navigate(props.to));
      }}
    />
  );
}
