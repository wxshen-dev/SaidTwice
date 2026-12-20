import type { Station, Arc } from "./atlasLayout";

function bounds(points: Station[]) {
  return {
    l: Math.min(...points.map((p) => p.x - p.region.w / 2)),
    r: Math.max(...points.map((p) => p.x + p.region.w / 2)),
    top: Math.min(...points.map((p) => p.y)) - 42,
    bottom: Math.max(...points.map((p) => p.y)) + 42,
  };
}

// Project the same graph into the area beside the reading pane. Inspecting a
// neighbor intentionally changes neither the anchor nor these bounds.
export function weekFrame(
  stations: Station[],
  ids: Set<number>,
  root: number | null | undefined,
  w: number,
  h: number,
  width: number,
  height: number,
  zoom: number,
  scrollX: number,
  scrollY: number,
) {
  const selected = stations.find((p) => p.node.id === root);
  if (!selected || !w || !h) return null;
  const mobile = w <= 700;
  const all = bounds(
    stations.filter((p) => p === selected || ids.has(p.node.id)),
  );
  const { l, r, top, bottom } = mobile ? bounds([selected]) : all;
  const pane = mobile ? 0 : Math.min(402, Math.max(310, w * 0.3)) + 30;
  const left = !mobile && l > width - r;
  const x0 = left ? pane : 0,
    x1 = left ? w : w - pane,
    y1 = mobile ? h * 0.41 : h;
  const k = Math.max(
    0.6,
    Math.min(zoom, (x1 - x0) / (r - l), y1 / (bottom - top)),
  );
  const x = scrollX - Math.max(0, (w - width * zoom) / 2);
  const y = scrollY - Math.max(0, (h - height * zoom) / 2);
  function offset(
    a: number,
    b: number,
    min: number,
    max: number,
    anchor: number,
    now: number,
  ) {
    if ((b - a) * k > max - min) return (min + max) / 2 - anchor * k;
    return Math.min(max - b * k, Math.max(min - a * k, now));
  }
  const dx =
    width * k <= x1 - x0
      ? (x0 + x1 - width * k) / 2
      : offset(l, r, x0, x1, selected.x, -x);
  const dy = offset(top, bottom, 0, y1, selected.y, -y);
  // The first view keeps the anchor readable. Explicit Fit includes every
  // connected note, even when the reader covers the bottom of a phone.
  const fit = Math.min(
    1,
    (x1 - x0) / (all.r - all.l),
    y1 / (all.bottom - all.top),
  );
  const center = { x: (x0 + x1) / 2, y: y1 / 2 };
  return {
    left,
    center,
    scroll: { x, y },
    initial: { x: dx, y: dy, k },
    fitted: {
      x: center.x - ((all.l + all.r) * fit) / 2,
      y: center.y - ((all.top + all.bottom) * fit) / 2,
      k: fit,
    },
  };
}

// Only place labels in actual gaps. Every relation is also readable in the pane.
export function wireNotes(
  arcs: Arc[],
  stations: Station[],
  label: (s: string) => string,
) {
  const result: { id: number; caption: string; x: number; y: number }[] = [];
  for (const { a, b, edge, captionY } of arcs) {
    const caption = label(edge.label).split(" · ")[0];
    if (!caption) continue;
    const x = (a.x + b.x) / 2;
    const mid = captionY ?? (a.y + b.y) / 2;
    const y = [mid, mid - 22, mid + 22, mid - 44, mid + 44].find(
      (point) =>
        point >= Math.min(a.y, b.y) &&
        point <= Math.max(a.y, b.y) &&
        !stations.some(
          (p) =>
            Math.abs(point - p.y) < 41 &&
            Math.abs(x - p.x) < p.region.w / 2 + 85,
        ) &&
        !result.some(
          (p) => Math.abs(point - p.y) < 28 && Math.abs(x - p.x) < 188,
        ),
    );
    if (y === undefined) continue;
    result.push({ id: edge.id, caption, x, y });
  }
  return result;
}
