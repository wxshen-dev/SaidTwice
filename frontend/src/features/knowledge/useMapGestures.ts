import { useLayoutEffect, useRef, useState, type HTMLAttributes } from "react";
import type { Point } from "./atlasLayout";
import type { useAtlasCamera } from "./useAtlasCamera";
import type { weekFrame } from "./weekFrame";

type View = Point & { k: number };

// Keep a point on the paper under the pointer (or between two fingertips).
function scale(
  view: View,
  factor: number,
  min: number,
  from: Point,
  to = from,
) {
  const k = Math.min(5, Math.max(min, view.k * factor));
  return {
    x: to.x - (from.x - view.x) * (k / view.k),
    y: to.y - (from.y - view.y) * (k / view.k),
    k,
  };
}

export function useMapGestures(
  atlas: ReturnType<typeof useAtlasCamera>,
  frame: ReturnType<typeof weekFrame>,
  scope: string,
) {
  // The overview owns the scroll position. While reading, move only the paper
  // inside it. Closing the sheet reveals the original camera without a jump.
  const [manual, setManual] = useState<View | null>(null);
  const view = frame && (manual ?? frame.initial);
  const minZoom = frame ? Math.min(0.5, frame.fitted.k) : atlas.minZoom;
  const drag = useRef<(Point & { id: number; start: Point }) | null>(null);
  const moved = useRef(false);
  const pinch = useRef<{ center: Point; span: number; start: View } | null>(
    null,
  );

  useLayoutEffect(() => {
    setManual(null);
    drag.current = pinch.current = null;
  }, [scope, atlas.size.w, atlas.size.h]);

  function zoomBy(factor: number, at?: Point) {
    if (frame) {
      setManual((v) =>
        scale(v ?? frame.initial, factor, minZoom, at ?? frame.center),
      );
    } else {
      atlas.camera(atlas.zoom * factor, undefined, at, !at);
    }
  }

  useLayoutEffect(() => {
    const el = atlas.viewport.current!;
    function wheel(e: WheelEvent) {
      if (e.metaKey || (!frame && e.ctrlKey)) return;
      if (!e.ctrlKey && (e.shiftKey || e.deltaX)) {
        if (!frame) return;
        e.preventDefault();
        setManual((prev) => {
          const v = prev ?? frame.initial;
          return {
            ...v,
            x: v.x - (e.deltaX || e.deltaY),
            y: v.y - (e.shiftKey ? 0 : e.deltaY),
          };
        });
        return;
      }
      e.preventDefault();
      const box = el.getBoundingClientRect();
      zoomBy(Math.exp(-e.deltaY * 0.0015), {
        x: e.clientX - box.left,
        y: e.clientY - box.top,
      });
    }
    function touch(e: TouchEvent) {
      // Avoid a browser fling swallowing the next tap after a one-finger pan.
      if (e.type === "touchmove" && e.touches.length === 1 && e.cancelable)
        e.preventDefault();
      if (!view || e.touches.length !== 2) {
        pinch.current = null;
        return;
      }
      if (e.cancelable) e.preventDefault();
      moved.current = true;
      drag.current = null;
      const [a, b] = e.touches;
      const box = el.getBoundingClientRect();
      const center = {
        x: (a.clientX + b.clientX) / 2 - box.left,
        y: (a.clientY + b.clientY) / 2 - box.top,
      };
      const span = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (!span) return;
      const p = pinch.current;
      if (!p) pinch.current = { center, span, start: view };
      else setManual(scale(p.start, span / p.span, minZoom, p.center, center));
    }
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("touchstart", touch, { passive: false });
    el.addEventListener("touchmove", touch, { passive: false });
    el.addEventListener("touchend", touch);
    el.addEventListener("touchcancel", touch);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("touchstart", touch);
      el.removeEventListener("touchmove", touch);
      el.removeEventListener("touchend", touch);
      el.removeEventListener("touchcancel", touch);
    };
  });

  const stop = () => (drag.current = null);
  const handlers: HTMLAttributes<HTMLDivElement> = {
    onPointerDown(e) {
      if (!e.isPrimary || e.button !== 0) return;
      moved.current = false;
      const el = e.currentTarget;
      drag.current = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        start: view ?? { x: -el.scrollLeft, y: -el.scrollTop },
      };
      // Preserve the original click target until the pointer travels.
      (e.target as Element).setPointerCapture(e.pointerId);
    },
    onPointerMove(e) {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      const dx = e.clientX - d.x,
        dy = e.clientY - d.y;
      if (!moved.current && Math.hypot(dx, dy) < 5) return;
      moved.current = true;
      const x = d.start.x + dx,
        y = d.start.y + dy;
      if (view) setManual({ x, y, k: view.k });
      else e.currentTarget.scrollTo(-x, -y);
    },
    onClickCapture(e) {
      if (moved.current && e.detail) {
        e.preventDefault();
        e.stopPropagation();
        moved.current = false;
      }
    },
    onLostPointerCapture: stop,
    onPointerCancel: stop,
    onPointerUp: stop,
  };

  return {
    handlers,
    zoomBy,
    fit: frame ? () => setManual(frame.fitted) : atlas.fit,
    zoom: view?.k ?? atlas.zoom,
    minZoom,
    adjusted: !!manual,
    transform:
      view && frame
        ? `translate(${view.x + frame.scroll.x}px,${view.y + frame.scroll.y}px) scale(${view.k})`
        : `scale(${atlas.zoom})`,
  };
}
