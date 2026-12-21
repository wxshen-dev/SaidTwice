import {
  useLayoutEffect,
  type PointerEvent,
  useRef,
  type ComponentProps,
  type RefObject,
} from "react";

type Props = Omit<ComponentProps<"dialog">, "ref" | "open" | "onCancel"> & {
  ref?: RefObject<HTMLDialogElement | null>;
  kind?: "dialog" | "sheet" | "confirm";
  onDismiss: () => void;
};

// Mount only when open. Close before React detaches the element, including
// when a nested dialog replaces a previous step or a route unmounts.
export function PaperLayer({
  kind = "dialog",
  ref,
  onDismiss,
  className = "",
  ...props
}: Props) {
  const local = useRef<HTMLDialogElement>(null);
  const element = ref ?? local;
  const backdrop = useRef(false);
  function outside(event: PointerEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return false;
    const box = event.currentTarget.getBoundingClientRect();
    return (
      event.clientX < box.left ||
      event.clientX >= box.right ||
      event.clientY < box.top ||
      event.clientY >= box.bottom
    );
  }
  useLayoutEffect(() => {
    const node = element.current!;
    const trigger = document.activeElement;
    node.showModal();
    node
      .querySelector<HTMLElement>("[data-initial-focus]")
      ?.focus({ preventScroll: true });
    return () => {
      const restore = node.contains(document.activeElement);
      node.close();
      if (
        restore &&
        trigger instanceof HTMLElement &&
        trigger.isConnected &&
        document.activeElement !== trigger
      ) {
        trigger.focus({ preventScroll: true });
      }
    };
  }, [element]);

  return (
    <dialog
      {...props}
      ref={element}
      className={`paper-layer ${className}`}
      data-layer={kind}
      onPointerDown={(event) => {
        backdrop.current =
          event.isPrimary && event.button === 0 && outside(event);
      }}
      onPointerUp={(event) => {
        if (backdrop.current && outside(event)) onDismiss();
        backdrop.current = false;
      }}
      onClickCapture={(event) => {
        if (event.currentTarget.hasAttribute("data-closing")) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onKeyDownCapture={(event) => {
        if (event.currentTarget.hasAttribute("data-closing")) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onCancel={(event) => {
        event.stopPropagation();
        event.preventDefault();
        onDismiss();
      }}
    />
  );
}
