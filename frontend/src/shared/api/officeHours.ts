import { request } from "./client";

export type Learning = { focus: string; approach: string; open: string };
export type Part = {
  kind:
    | "reading"
    | "class"
    | "material"
    | "method"
    | "example"
    | "explain"
    | "limits";
  text: string;
  heading: string;
  sources: string[];
};
export type Reply = {
  title: string;
  paragraphs: Part[];
  suggestions: string[];
  learning: Learning;
};
export type Passage = {
  id: string;
  title: string;
  name: string;
  material: number;
  location: number;
  pdf: boolean;
  slides: boolean;
  ocr: boolean;
  time: string | null;
  part: string | null;
  day: string | null;
  text: string;
  kind: string;
};
export type Stats = {
  depth: number;
  reuse: boolean;
  restored: boolean;
  sentSources: string[];
  reusedSources: string[];
  inputTokens?: number;
  cachedInputTokens?: number;
  compacted?: boolean;
};
export type Overview = {
  enabled: boolean;
  cli: boolean;
  search: boolean;
  documents: number;
  available: number;
  lessons: number;
  topics: [string, string][];
};
export type HistoryItem = {
  course: number;
  question: string;
  response: string;
  refs: string[];
  topics: string[];
  cited: string[];
  note: Learning;
};
type Query = {
  ticket: string;
  question: string;
  language: "en" | "zh" | "bi";
  history: HistoryItem[];
  key: string | null;
  focus: string;
  focus_refs: string[];
  pinned: string | null;
};
type Progress =
  | { type: "ready" | "connected" }
  | {
      type: "sources";
      mode: "same" | "switch" | "standalone" | "pinned";
      items: Passage[];
      topics: string[];
    }
  | { type: "parts"; paragraphs: Part[] }
  | {
      type: "done";
      answer: Reply;
      profile: Stats;
      nextKey: string;
      historyText: string;
    }
  | { type: "error"; code: string };
const base = (id: number) => "/courses/" + id + "/office-hours";
export const office = {
  status: (id: number, signal: AbortSignal) =>
    request<Overview>(base(id), { signal }),
  find: (id: number, q: string, offset: number, signal: AbortSignal) =>
    request<{ total: number; items: Passage[] }>(
      base(id) + "/sources?offset=" + offset + "&q=" + encodeURIComponent(q),
      { signal },
    ),
  cancel: (id: number, ticket: string) =>
    request(base(id) + "/cancel", {
      method: "POST",
      body: JSON.stringify({ ticket }),
    }),
  async ask(
    id: number,
    query: Query,
    signal: AbortSignal,
    receive: (ev: Progress) => void,
  ) {
    const res = await fetch("/api" + base(id) + "/ask", {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...query,
        authorization: "OpenAI via Codex CLI · one request",
      }),
    });
    if (!res.ok || !res.body) {
      const problem = await res.json().catch(() => null);
      throw Error(
        typeof problem?.detail === "string" ? problem.detail : "invalid",
      );
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let pending = "";
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) throw Error("offline");
        pending += value;
        const lines = pending.split("\n");
        pending = lines.pop()!;
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line) as Progress;
          if (event.type === "error") throw Error(event.code);
          receive(event);
          if (event.type === "done") return;
        }
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  },
};
