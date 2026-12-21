import type { ComponentProps } from "react";
import { FieldEdge } from "./FieldEdge";

// React 19 forwards ref, name, constraints and events to the native element.
// The frame is the flex/grid item and never intercepts selection or scrolling.
export function Input(props: ComponentProps<"input">) {
  return (
    <span className="ink-field field-input">
      <input {...props} />
      <FieldEdge shape="input" />
    </span>
  );
}

export function SearchField(props: ComponentProps<"input">) {
  return (
    <span className="ink-field field-search">
      <input aria-label={props.placeholder} {...props} type="search" />
      <FieldEdge shape="search" />
    </span>
  );
}

export function Select(props: ComponentProps<"select">) {
  return (
    <span className="ink-field field-select">
      <select {...props} />
      <FieldEdge shape="select" />
    </span>
  );
}

export function TextArea(props: ComponentProps<"textarea">) {
  return (
    <span className="ink-field field-note">
      <textarea {...props} />
      <FieldEdge shape="note" />
    </span>
  );
}
