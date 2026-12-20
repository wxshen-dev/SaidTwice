import type {
  HistoryItem,
  Learning,
  Part,
  Passage,
  Reply,
  Stats,
} from "../../shared/api/officeHours";

export type Turn = {
  id: string;
  question: string;
  parts: Part[];
  sources: Passage[];
  topics: string[];
  fresh: boolean;
  focus?: Focus;
  pin?: Passage;
  answer?: Reply;
  profile?: Stats;
  historyText?: string;
  key?: string;
  error?: string;
  stage?: string;
};
export type Focus = { text: string; refs: string[]; turn: string };
export type Thread = { id: string; rows: Turn[] };
export type Translate = (en: string, zh: string) => string;
export function anchor(p: Passage, t: Translate) {
  return p.time
    ? [p.day, p.part, p.time].filter(Boolean).join(" · ")
    : p.pdf
      ? "PDF " + t("p. ", "第 ") + p.location + t("", " 页")
      : p.slides
        ? t("Slide ", "幻灯片 ") + p.location
        : t("Passage ", "段落 ") + p.location;
}
export function historyFor(course: number, rows: Turn[], focus?: Focus) {
  const completed = rows.filter((r) => r.answer);
  const current = completed.slice(
    Math.max(
      0,
      completed.findLastIndex((r) => r.fresh),
    ),
  );
  if (focus && !current.some((r) => r.id === focus.turn)) return [];
  const recent =
    current.length > 5 ? [current[0], ...current.slice(-4)] : current;
  return recent.map<HistoryItem>((r) => ({
    course,
    question: r.question,
    response: r.historyText!,
    note: r.answer!.learning,
    refs: r.sources.map((p) => p.id),
    topics: r.topics,
    cited: [...new Set(r.parts.flatMap((p) => p.sources))],
  }));
}
export const blank = (): Thread => ({ id: crypto.randomUUID(), rows: [] });
const storageKey = (id: number) => "saidtwice.office.v1." + id;
export function restore(course: number): Thread[] {
  try {
    const saved = JSON.parse(
      sessionStorage.getItem(storageKey(course)) || "[]",
    ) as Thread[];
    if (
      Array.isArray(saved) &&
      saved.length &&
      saved.every(
        (s) =>
          s.id &&
          Array.isArray(s.rows) &&
          s.rows.every(
            (r) => r.question && r.answer?.learning && r.historyText,
          ),
      )
    )
      return saved;
  } catch {
    /* Storage is optional. */
  }
  return [blank()];
}
export function persist(course: number, threads: Thread[]) {
  try {
    // Keep the live thread unbounded. Reloads restore only recent, complete exchanges, without session keys.
    const saved = threads.slice(0, 8).map((thread) => {
      const complete = thread.rows.filter((r) => r.answer);
      const start = Math.max(
        0,
        complete.findLastIndex((r) => r.fresh),
      );
      // Do not splice a previous topic onto a long-running discussion after a reload.
      const rows =
        complete.length - start > 32
          ? [complete[start], ...complete.slice(-31)]
          : complete.slice(-32);
      return {
        id: thread.id,
        rows: rows.map((r) => ({ ...r, key: undefined })),
      };
    });
    sessionStorage.setItem(storageKey(course), JSON.stringify(saved));
    return true;
  } catch {
    try {
      sessionStorage.removeItem(storageKey(course));
    } catch {
      /* unavailable */
    }
    return false;
  }
}
export const prompts = (t: Translate) => [
  t(
    "I’m stuck here. Show me the missing step another way.",
    "这一步我还是没懂，换个思路讲讲。",
  ),
  t("Can you illustrate this with an example?", "用例子讲讲这句话。"),
  t("Why does this follow?", "为什么这一步成立？"),
];
export function studyNotes(note: Learning, t: Translate) {
  return [
    [t("Question in focus", "正在讨论"), note.focus],
    [t("Approach used", "这次的讲法"), note.approach],
    [t("Open question", "待澄清"), note.open],
  ].filter(([, v]) => v);
}
export function problem(code: string, t: Translate) {
  const errors: Record<string, [string, string]> = {
    no_match: [
      "No matching course text. Select a passage or rephrase. Nothing sent.",
      "没有匹配的课程原文。请选一段资料或换个说法，未发送。",
    ],
    disabled: [
      "Study CLI is disabled in local settings.",
      "本机未启用学习模型。",
    ],
    cli: [
      "Codex CLI was not found on this computer.",
      "本机找不到 Codex CLI。",
    ],
    busy: [
      "Another question is still running. Please wait.",
      "另一轮还在进行，请稍后再试。",
    ],
    login: [
      "Sign in to the local Codex CLI with ChatGPT.",
      "请用 ChatGPT 登录本机 Codex CLI。",
    ],
    limit: [
      "OpenAI returned a usage limit. Try later.",
      "OpenAI 暂时限流，请稍后再试。",
    ],
    timeout: [
      "The request timed out. No automatic retry.",
      "请求超时，未自动重试。",
    ],
    cancel: [
      "Stopped. The request may have used quota.",
      "已停止，已发出的请求可能消耗额度。",
    ],
    citation: [
      "The sources could not be verified. Answer withheld.",
      "引用未通过核对，回答已撤回。",
    ],
    offline: [
      "Connection interrupted. Check the local service.",
      "连接中断，请检查本地服务。",
    ],
    invalid: [
      "Check the selected material and question. Nothing sent.",
      "请检查所选资料和提问，未发送。",
    ],
    large: ["Course exceeds the local index limit.", "课程超过本地索引容量。"],
    long: ["Context is too long. Try a new topic.", "上下文过长，请另开话题。"],
    isolation: [
      "Could not isolate the CLI session. Nothing sent.",
      "未能隔离模型会话，未发送。",
    ],
    search: [
      "Local search is unavailable. Check Node.js.",
      "本地检索不可用，请检查 Node.js。",
    ],
  };
  return errors[code]
    ? t(...errors[code])
    : t(
        "No usable response. Edit and send again.",
        "没有得到有效回答，可编辑后再发送。",
      );
}
