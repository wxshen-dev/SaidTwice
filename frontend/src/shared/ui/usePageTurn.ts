import { useState } from "react";

// Remember the direction on the *displayed* page, even if more data arrives.
// Keep controls outside the keyed content so keyboard focus stays put.
export function usePageTurn(position: number | undefined) {
  const [turn, setTurn] = useState({ position, back: false });
  if (position !== undefined && position !== turn.position) {
    setTurn({ position, back: position < (turn.position ?? position) });
  }
  return turn.back ? "motion-back" : "motion-forward";
}
