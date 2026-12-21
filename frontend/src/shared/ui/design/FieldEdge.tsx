import { useLayoutEffect, useRef } from "react";

type Shape = "input" | "search" | "select" | "note";

// The strokes share the same coordinates. Keep pen weight, corner radii
// and short retraced marks independent of the width of the writing surface.
const strokes = {
  input: { direction: 1, start: 6, end: 5 },
  search: { direction: -1, start: 7, end: 4 },
  select: { direction: 0.78, start: 5, end: 6 },
  note: { direction: -0.98, start: 8, end: 5 },
};

function draw(w: number, h: number, shape: Shape) {
  const { direction, start, end } = strokes[shape];
  const bend = (w > 290 ? 1.48 : 1.07) * direction;
  const sway = (h > 50 ? 1.46 : 0.69) * direction;
  const reach = Math.min(74, w * 0.31);
  const top =
    w > 245
      ? `C ${w * 0.05} ${-0.72 * bend} ${w * 0.18} ${0.34 * bend} ${w * 0.207} ${0.07 * bend}
       C ${w * 0.27} ${-0.18 * bend} ${w * 0.32} ${1.1 * bend} ${w * 0.41} ${0.4 * bend}`
      : `C ${w * 0.14} ${-0.95 * bend} ${w * 0.26} ${1.42 * bend} ${w * 0.41} ${0.4 * bend}`;
  const side = `C ${w - 1.44 * sway} ${h * 0.42} ${w + 1.7 * sway} ${h * 0.73} ${w - 0.2} ${h - 4.6}
    Q ${w - 0.5} ${h + 0.52} ${w - 7.2} ${h - 0.02}
    C ${w * 0.83} ${h + 0.82 * bend} ${w * 0.69} ${h - 1.49 * bend} ${w * 0.54} ${h - 0.25 * bend}
    S ${w * 0.19} ${h + 0.96 * bend} 5.1 ${h - 0.32}`;
  const edge = `M ${start} .22 ${top} S ${w * 0.73} ${-0.94 * bend} ${w - end} .32
    C ${w - 1} -.08 ${w + 0.36} 1.72 ${w - 0.28} 7.5 ${side}
    Q -.52 ${h - 0.22} .2 ${h - 6.4}
    C ${1.6 * sway} ${h * 0.6} ${-1.78 * sway} ${h * 0.34} .07 4.7
    Q .24 .12 ${start} .22 Z`;
  const trace = `M 1.28 ${Math.min(23, h * 0.44)} Q -1.28 -.34 4.5 .9 Q 12 2.12 ${reach} ${0.12 * bend}
    M ${w - reach * 1.37} ${h - 0.35} Q ${w - 12} ${h - 2.73} ${w - 5.4} ${h - 0.83}
    Q ${w + 0.76} ${h - 0.55} ${w - 1.05} ${h - 13}`;
  return { side: `M ${w - 0.28} 7.5 ${side}`, edge, trace };
}

export function FieldEdge({ shape }: { shape: Shape }) {
  const layer = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const svg = layer.current!;
    // Only the decorative paths change on resize. Input, selection and
    // scroll position stay under the browser's control.
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (!width || !height) return;
      const { side, edge, trace } = draw(width, height, shape);
      svg.children[0].setAttribute("d", side);
      svg.children[1].setAttribute("d", edge);
      svg.children[2].setAttribute("d", trace);
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, [shape]);
  return (
    <svg
      className="field-edge"
      aria-hidden="true"
      focusable="false"
      ref={layer}
    >
      <path className="field-shadow" />
      <path />
      <path className="field-trace" />
    </svg>
  );
}
