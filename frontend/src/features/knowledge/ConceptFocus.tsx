import { useMapText } from "../../shared/ui/MapLanguage";
import { useEffect, useRef, useLayoutEffect, useState } from "react";
import type { MapLane } from "./atlasLayout";
import { ArrowLeft, Network } from "lucide-react";
import type { GraphNode, GraphRelation } from "../../shared/api";
import { useLanguage } from "../../shared/ui/Language";

export function ConceptFocus({
  light,
  paused,
  lanes,
  anchor,
  nodes,
  edges,
  selected,
  inspect,
  close,
}: {
  light: boolean;
  paused: boolean;
  lanes: MapLane[];
  anchor: GraphNode;
  nodes: Map<number, GraphNode>;
  edges: GraphRelation[];
  selected: number | null;
  inspect: (id: number) => void;
  close: () => void;
}) {
  const back = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [links, setLinks] = useState<string[]>([]);
  useLayoutEffect(() => {
    const root = panel.current!;
    const stacks = root.querySelectorAll(".focus-stack");
    function draw() {
      const box = root.getBoundingClientRect();
      const center = root
        .querySelector(".focus-anchor")!
        .getBoundingClientRect();
      const paths: string[] = [];
      if (box.width > 580)
        stacks.forEach((stack) => {
          const bounds = stack.getBoundingClientRect();
          const left = stack.closest(".incoming");
          const x1 = (left ? bounds.right : center.right) - box.left;
          const x2 = (left ? center.left : bounds.left) - box.left;
          const mid = (x1 + x2) / 2;
          stack.querySelectorAll("button").forEach((card) => {
            const rect = card.getBoundingClientRect();
            const y = rect.top + rect.height / 2;
            if (y < bounds.top || y > bounds.bottom) return;
            const row = y - box.top,
              anchorY = center.top + center.height / 2 - box.top;
            const a = left ? row : anchorY,
              b = left ? anchorY : row;
            paths.push(`M${x1} ${a} C${mid} ${a},${mid} ${b},${x2 - 2} ${b}`);
          });
        });
      setLinks(paths);
    }
    const observer = new ResizeObserver(draw);
    observer.observe(root);
    stacks.forEach((stack) => {
      observer.observe(stack);
      stack.addEventListener("scroll", draw);
    });
    return () => {
      observer.disconnect();
      stacks.forEach((stack) => stack.removeEventListener("scroll", draw));
    };
  }, [anchor.id, edges]);
  const { t } = useLanguage();
  const { label } = useMapText();
  useEffect(() => {
    back.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    function exit(event: KeyboardEvent) {
      if (event.key === "Escape" && !document.querySelector("dialog[open]"))
        close();
    }
    document.addEventListener("keydown", exit);
    return () => document.removeEventListener("keydown", exit);
  }, [close]);
  const tone = (node: GraphNode) =>
    "tone-" + (lanes.findIndex((l) => l.id === node.group_id) % 7);
  function column(incoming: boolean) {
    const matches = edges.filter((edge) =>
      incoming ? edge.target_id === anchor.id : edge.source_id === anchor.id,
    );
    if (!matches.length) return null;
    return (
      <div className={`focus-links ${incoming ? "incoming" : "outgoing"}`}>
        <h4>
          {incoming
            ? t("Leads here", "指向此概念")
            : t("Leads to", "从此概念出发")}
        </h4>
        <div className="focus-stack">
          {matches.map((edge) => {
            const node = nodes.get(incoming ? edge.source_id : edge.target_id);
            if (!node) return null;
            return (
              <button
                key={edge.id}
                className={tone(node)}
                title={label(node.title) + " · " + label(edge.label)}
                aria-pressed={selected === node.id}
                onClick={() => inspect(node.id)}
              >
                <strong>{label(node.title)}</strong>
                <span>
                  {label(edge.label, true).split(" · ")[0] ||
                    edge.relation_type.replaceAll("_", " ")}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  const connected = edges.some(
    (e) => e.source_id === anchor.id || e.target_id === anchor.id,
  );
  return (
    <section
      className={
        "concept-focus motion-fade" +
        (light ? " daylight" : "") +
        (paused ? " paused" : "")
      }
    >
      <div className="focus-bar">
        <button onClick={close} ref={back}>
          <ArrowLeft className="icon-inline" />
          {t("Back to map", "返回全图")}
        </button>
        <span>{lanes.find((l) => l.id === anchor.group_id)?.name}</span>
      </div>
      <div className="focus-layout" ref={panel}>
        <svg aria-hidden="true" className="focus-wires">
          <defs>
            <marker
              id="branch-tip"
              markerWidth="6"
              markerHeight="6"
              refX="5"
              refY="3"
              orient="auto"
            >
              <path d="M0 0 L6 3 L0 6 Z" fill="var(--map-link)" />
            </marker>
          </defs>
          {links.map((d, i) => (
            <g key={i}>
              <path
                d={d}
                fill="none"
                stroke="var(--map-link)"
                strokeWidth="var(--map-arrow-pen)"
                markerEnd="url(#branch-tip)"
              />
              <path d={d} className="atlas-flow" pathLength="100" fill="none" />
            </g>
          ))}
        </svg>
        {column(true)}
        <button
          className={"focus-anchor " + tone(anchor)}
          title={label(anchor.title)}
          aria-pressed={selected === anchor.id}
          onClick={() => inspect(anchor.id)}
        >
          <Network className="icon-tool" />
          <strong>{label(anchor.title)}</strong>
        </button>
        {column(false)}
      </div>
      {!connected && (
        <p>
          {t("No connections saved for this concept.", "此概念尚未建立关联。")}
        </p>
      )}
    </section>
  );
}
