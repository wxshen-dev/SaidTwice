import { useEffect, useLayoutEffect, useRef } from "react";
import type { TranscriptSegment } from "../../shared/api";

export function useTranscriptPosition(
  segments: TranscriptSegment[],
  partial: string,
) {
  const transcriptRef = useRef<HTMLDivElement>(null);
  const follow = useRef(true);

  useEffect(() => {
    const body = transcriptRef.current;
    if (body && follow.current) body.scrollTop = body.scrollHeight;
  }, [segments, partial]);

  // Translations can arrive out of reading order. Follow the latest caption
  // only at the live edge. Otherwise keep the first readable line in place.
  useLayoutEffect(() => {
    const body = transcriptRef.current;
    if (!body || !segments.length) return;
    const lines = Array.from(body.querySelectorAll<HTMLElement>("[data-turn]"));
    const top = (line: HTMLElement) =>
      line.getBoundingClientRect().top - body.getBoundingClientRect().top;
    let anchor: HTMLElement | undefined;
    let offset = 0;
    let adjusted: number | undefined;
    function remember() {
      anchor = lines.find((line) => top(line) >= 0);
      if (anchor) offset = top(anchor);
    }
    const onScroll = () => {
      if (body.scrollTop === adjusted) return;
      follow.current =
        body.scrollHeight - body.clientHeight - body.scrollTop < 36;
      if (!follow.current) remember();
    };
    if (!follow.current) remember();
    const observer = new ResizeObserver(() => {
      if (follow.current) body.scrollTop = body.scrollHeight;
      else if (anchor) body.scrollTop += top(anchor) - offset;
      adjusted = body.scrollTop;
    });
    observer.observe(body);
    lines.forEach((line) => observer.observe(line));
    body.addEventListener("scroll", onScroll);
    return () => {
      observer.disconnect();
      body.removeEventListener("scroll", onScroll);
    };
  }, [segments]);

  return { transcriptRef, follow };
}
