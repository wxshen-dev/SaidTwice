import { studyColumns } from "./studyColumns";
import { useLayoutEffect, useRef, useState, useMemo } from "react";
import type { GraphRelation } from "../../shared/api";
import { atlasLayout, type Point, type MapLane } from "./atlasLayout";

export function useAtlasCamera(
  lanes: MapLane[],
  edges: GraphRelation[],
  requestedGroup: number | null,
  screen: boolean,
  toggleScreen: () => void,
  columns: boolean,
  day = "",
  inspecting = false,
) {
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  // Give even a fitted class room to move. Camera coordinates exclude the
  // gutters, so the same world position survives a resize or a week change.
  const gx = Math.round(size.w * 0.45);
  const gy = Math.round(size.h * 0.45);
  const gutter = useRef({ x: 0, y: 0 });
  const cameras = useRef(
    new Map<string, { x: number; y: number; z: number }>(),
  );
  const [scroll, setScroll] = useState({ x: 0, y: 0 });
  const restoring = useRef<{ x: number; y: number; z: number } | null>(null);
  const last = useRef({ x: 0, y: 0, z: 1 });
  useLayoutEffect(() => {
    const el = viewport.current!;
    const record = () => {
      last.current.x = el.scrollLeft - gutter.current.x;
      last.current.y = el.scrollTop - gutter.current.y;
    };
    const to = cameras.current.get(day) ?? { x: 0, y: 0, z: 1 };
    last.current = { ...to };
    restoring.current = to;
    setZoom(to.z);
    setScroll({ x: to.x, y: to.y });
    el.addEventListener("scroll", record);
    return () => {
      el.removeEventListener("scroll", record);
      cameras.current.set(day, { ...last.current });
    };
  }, [day]);
  useLayoutEffect(() => {
    const el = viewport.current!;
    const old = gutter.current;
    gutter.current = { x: gx, y: gy };
    const saved = restoring.current;
    if (saved && saved.z !== zoom) return;
    if (saved) el.scrollTo(saved.x + gx, saved.y + gy);
    else if (old.x !== gx || old.y !== gy)
      el.scrollTo(last.current.x + gx, last.current.y + gy);
    restoring.current = null;
    setScroll({ x: el.scrollLeft - gx, y: el.scrollTop - gy });
  }, [day, inspecting, zoom, gx, gy]);
  useLayoutEffect(() => {
    last.current.z = zoom;
  }, [zoom, day]);
  const pending = useRef<{
    x: number;
    y: number;
    from: number;
    left: number;
    top: number;
    smooth: boolean;
  } | null>(null);
  const layout = useMemo(
    () =>
      (columns ? studyColumns : atlasLayout)(
        lanes,
        edges,
        Math.max(size.w, 270),
        size.h,
      ),
    [lanes, edges, size, columns],
  );
  // The map may be hidden behind a concept or route when fullscreen ends.
  // Restore once the inline viewport and its new layout are both measurable.
  const saved = useRef<{ z: number; x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    if (!screen) return;
    setZoom(1);
    last.current.x = last.current.y = 0;
    viewport.current!.scrollTo(gx, gy);
  }, [screen]);
  useLayoutEffect(() => {
    const el = viewport.current!;
    if (screen || !saved.current || !el.clientWidth) return;
    const { x, y, z } = saved.current;
    if (zoom !== z) {
      setZoom(z);
      return;
    }
    if (size.w !== el.clientWidth || size.h !== el.clientHeight) return;
    el.scrollTo(x + gx, y + gy);
    saved.current = null;
  });
  const center = (z: number) => Math.max(0, (size.h - layout.height * z) / 2);
  function camera(next: number, world?: Point, at?: Point, smooth = true) {
    const el = viewport.current!;
    const k = Math.min(5, Math.max(Math.min(0.72, fitZoom), next));
    const pos = at ?? { x: el.clientWidth / 2, y: el.clientHeight / 2 };
    const offset = (z: number) => Math.max(0, (size.w - layout.width * z) / 2);
    const point = world ?? {
      x: (el.scrollLeft - gx + pos.x - offset(zoom)) / zoom,
      y: (el.scrollTop - gy + pos.y - center(zoom)) / zoom,
    };
    const x = gx + point.x * k - pos.x + offset(k),
      y = gy + point.y * k - pos.y + center(k);
    if (k === zoom) {
      el.scrollTo({
        left: x,
        top: y,
        behavior:
          smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "smooth"
            : "instant",
      });
      return;
    }
    pending.current = {
      x,
      y,
      from: zoom,
      left: el.scrollLeft - offset(zoom),
      top: el.scrollTop - center(zoom),
      smooth,
    };
    setZoom(k);
  }
  function goToGroup(r: (typeof layout.regions)[number]) {
    camera(Math.min(size.w / r.w, size.h / r.h), {
      x: r.x + r.w / 2,
      y: r.y + r.h / 2,
    });
  }
  useLayoutEffect(() => {
    const el = viewport.current!;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth && el.clientHeight)
        setSize((prev) =>
          prev.w === el.clientWidth && prev.h === el.clientHeight
            ? prev
            : { w: el.clientWidth, h: el.clientHeight },
        );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = viewport.current!;
    const move = pending.current;
    if (move) {
      el.scrollTo(move.x, move.y);
      const sheet = canvas.current!;
      sheet.getAnimations().forEach((a) => a.cancel());
      if (
        move.smooth &&
        !matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        const css = getComputedStyle(el);
        const dx =
            el.scrollLeft -
            move.left -
            Math.max(0, (size.w - layout.width * zoom) / 2),
          dy = el.scrollTop - move.top - center(zoom);
        sheet.animate(
          [
            {
              transform:
                "translate(" + dx + "px," + dy + "px) scale(" + move.from + ")",
            },
            { transform: "scale(" + zoom + ")" },
          ],
          {
            duration: parseFloat(css.getPropertyValue("--motion-map-camera")),
            easing: css.getPropertyValue("--motion-ease").trim(),
          },
        );
      }
      pending.current = null;
    }
  });
  const located = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!requestedGroup) {
      located.current = null;
      return;
    }
    if (
      requestedGroup === located.current ||
      !size.w ||
      screen ||
      !viewport.current?.clientWidth
    )
      return;
    const group = layout.regions.find((r) => r.lane.id === requestedGroup);
    if (group) {
      located.current = requestedGroup;
      goToGroup(group);
    }
  });

  function expand() {
    const el = viewport.current!;
    if (!screen)
      saved.current = { z: zoom, x: el.scrollLeft - gx, y: el.scrollTop - gy };
    toggleScreen();
  }
  const fitZoom = Math.min(1, size.h / layout.height, size.w / layout.width);
  function fit() {
    camera(fitZoom, { x: layout.width / 2, y: layout.height / 2 });
  }
  return {
    viewport,
    canvas,
    layout,
    zoom,
    expand,
    camera,
    fit,
    goToGroup,
    size,
    scroll,
    minZoom: Math.min(0.72, fitZoom),
    space: {
      width: Math.max(layout.width * zoom, size.w) + 2 * gx,
      height: Math.max(layout.height * zoom, size.h) + 2 * gy,
    },
  };
}
