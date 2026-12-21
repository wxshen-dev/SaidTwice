import { useTranscriptPosition } from "./useTranscriptPosition";
import { SlideRegion } from "../../shared/ui/design/SlideRegion";
import { usePageTurn } from "../../shared/ui/usePageTurn";
import { EmptyState, Feedback } from "../../shared/ui/design/Information";
import { Tabs } from "../../shared/ui/design/Tabs";
import { Input, Select, TextArea } from "../../shared/ui/design/Fields";
import { PageHeading } from "../../shared/ui/PageHeading";
import { useMapText } from "../../shared/ui/MapLanguage";
import { ClassroomSchedule, ClassSetup, type SetupProps } from "./ClassSetup";
import { ClassBrief } from "./ClassBrief";
import { ClassRecap } from "./ClassRecap";
import { useCaptions } from "./useCaptions";
import { studyAI } from "../../shared/api/studyAI";
import { DiscussionPanel } from "./DiscussionPanel";
import { useLanguage } from "../../shared/ui/Language";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Link } from "react-router";
import {
  api,
  type AudioEvent,
  type Course,
  type DiscussionQuestion,
  type Graph,
  type InferenceStatus,
  type Lecture,
  type ProfessorSignal,
  type TranscriptSegment,
} from "../../shared/api";
import "./live-classroom.css";

type Capture = {
  stream: MediaStream;
  context: AudioContext;
  source: MediaStreamAudioSourceNode;
  node: AudioWorkletNode;
  socket: WebSocket;
};
const clock = (ms: number) => new Date(ms).toISOString().slice(11, 19);

async function requestMicrophone(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia)
    throw new Error("This browser does not expose microphone capture.");
  const request = navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
  });
  let timer: number | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(
          () =>
            reject(
              new Error(
                "Microphone permission did not resolve. Check browser access and try again.",
              ),
            ),
          10_000,
        );
      }),
    ]);
  } catch (issue) {
    void request.then(
      (stream) => stream.getTracks().forEach((track) => track.stop()),
      () => undefined,
    );
    throw issue;
  } finally {
    window.clearTimeout(timer);
  }
}

const showFixtures = import.meta.env.VITE_SHOW_FIXTURES === "true";

export function LiveClassroomPage({ course }: { course: Course | null }) {
  return (
    <ClassroomSchedule key={course?.id} course={course}>
      {(setup) => <ClassroomSession course={course} setup={setup} />}
    </ClassroomSchedule>
  );
}

function ClassroomSession({
  course,
  setup,
}: {
  course: Course | null;
  setup: SetupProps;
}) {
  const [session, setSession] = useState<Lecture | null>(null);
  const activeSession = useRef<number | undefined>(undefined);
  activeSession.current = session?.id;
  const freshSession = useRef<number | null>(null);
  const [history, setHistory] = useState<Lecture[]>([]);
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [questions, setQuestions] = useState<DiscussionQuestion[]>([]);
  const [graph, setGraph] = useState<Graph | null>(null);
  const [reviewSegment, setReviewSegment] = useState("");
  const [reviewConcept, setReviewConcept] = useState("");
  const [reviewType, setReviewType] =
    useState<ProfessorSignal["signal_type"]>("lecture_emphasis");
  const [reviewTitle, setReviewTitle] = useState("");
  const [reviewRationale, setReviewRationale] = useState("");
  const [mode, setMode] = useState<Lecture["mode"]>("captions_only");
  const [provider, setProvider] = useState<"codex_cli" | "claude_cli">(
    "codex_cli",
  );
  const [origin, setOrigin] = useState<Lecture["origin"]>("microphone");
  const [permission, setPermission] = useState(false);
  const [inference, setInference] = useState<InferenceStatus | null>(null);
  const [partial, setPartial] = useState("");
  const [fixtureText, setFixtureText] = useState("");
  const [fixtureSeconds, setFixtureSeconds] = useState(3);
  const [focusMode, setFocusMode] = useState(false);
  const { t } = useLanguage();
  const { label } = useMapText();
  const [brief, setBrief] = useState("");
  const [loadingContext, setLoadingContext] = useState(true);
  const [preparing, setPreparing] = useState(false);
  const [reviewTab, setReviewTab] = useState("recap");
  const [settingUp, setSettingUp] = useState(false);
  const ended = session?.status === "ended";
  const reviewing = reviewTab === "evidence";
  const hasDiscussion = questions.some((q) => !!q.answer_en);
  const [highlight, setHighlight] = useState<number | null>(null);
  function locate(id: number) {
    const target = transcriptRef.current?.querySelector<HTMLElement>(
      '[data-turn="' + id + '"]',
    );
    if (!target) return false;
    follow.current = false;
    setHighlight(id);
    target.focus({ preventScroll: true });
    target.scrollIntoView({
      block: "center",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
    return true;
  }

  const captions = useCaptions(segments, session?.id);
  useEffect(() => {
    setBrief("");
    setReviewTab("recap");
    setHighlight(null);
    setSettingUp(false);
    if (
      !session ||
      session.status === "ended" ||
      session.mode !== "discussion_support"
    )
      return;
    let active = true;
    studyAI
      .notes(session.id)
      .then((n) => {
        if (active) setBrief(n.brief?.background ?? "");
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [session?.id, session?.status === "ended"]);
  const [offset, setOffset] = useState(0);
  const pageTurn = usePageTurn(-offset);
  const [total, setTotal] = useState(0);
  const { transcriptRef, follow } = useTranscriptPosition(segments, partial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [now, setNow] = useState(Date.now());
  const capture = useRef<Capture | null>(null);

  useLayoutEffect(() => {
    if (!focusMode || settingUp || !session) return;
    const rail = document.querySelector<HTMLElement>(".app > .sidebar");
    if (!rail) return;
    rail.inert = true;
    document.body.classList.add("live-focus");
    return () => {
      rail.inert = false;
      document.body.classList.remove("live-focus");
    };
  }, [focusMode, settingUp, session?.id]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!course) {
      setSession(null);
      setHistory([]);
      return;
    }
    let live = true;
    setError("");
    Promise.all([api.lectures(course.id), api.inferenceStatus()])
      .then(([page, status]) => {
        if (!live) return;
        const visible = showFixtures
          ? page.items
          : page.items.filter((item) => item.origin !== "fixture");
        setHistory(visible);
        const latest = visible[0];
        setSession(latest?.status === "ended" ? null : (latest ?? null));
        setInference(status);
      })
      .catch((issue) => live && setError((issue as Error).message));
    return () => {
      live = false;
    };
  }, [course?.id]);
  useEffect(() => {
    if (!course || session?.status !== "ended") return;
    let current = true;
    api
      .graph(course.id)
      .then((model) => {
        if (current) setGraph(model);
      })
      .catch((issue) => {
        if (current) setError((issue as Error).message);
      });
    return () => {
      current = false;
    };
  }, [course?.id, session?.status]);
  useEffect(() => {
    setTotal(0);
    setOffset(0);
    setReviewTab("recap");
    setReviewSegment("");
    setReviewConcept("");
    setReviewTitle("");
    setReviewRationale("");
    setPermission(false);
    follow.current = session?.status !== "ended";
    setSegments([]);
    setQuestions([]);
    if (!session) {
      return;
    }
    setMode(session.status === "ended" ? "captions_only" : session.mode);
    setOrigin(
      session.status === "ended" && session.origin === "manual"
        ? "microphone"
        : session.origin,
    );
    if (session.provider) setProvider(session.provider);

    if (freshSession.current === session.id) {
      freshSession.current = null;
      return;
    }
    let live = true;
    Promise.all([api.transcript(session.id), api.lectureQuestions(session.id)])
      .then(([transcript, found]) => {
        if (live) {
          setSegments(transcript.items);
          setTotal(transcript.total);
          setQuestions(found.items);
        }
      })
      .catch((issue) => live && setError((issue as Error).message));
    return () => {
      live = false;
    };
  }, [session?.id]);
  useEffect(
    () => () => {
      const current = capture.current;
      if (current) {
        current.node.port.onmessage = null;
        current.stream.getTracks().forEach((track) => track.stop());
        current.socket.close();
        void current.context.close();
        capture.current = null;
      }
    },
    [],
  );

  function onAudioEvent(event: AudioEvent) {
    if (event.type === "partial") setPartial(event.text);
    if (event.type === "final") {
      setPartial("");
      setTotal((n) => n + 1);
      setSegments((current) =>
        current.some((item) => item.id === event.segment.id)
          ? current
          : [...current.slice(-99), event.segment],
      );
      if (event.question)
        setQuestions((current) =>
          current.some((item) => item.id === event.question!.id)
            ? current
            : [...current, event.question!],
        );
    }
    if (
      event.type === "asr_error" ||
      event.type === "audio_error" ||
      event.type === "session_error" ||
      event.type === "speaker_error"
    )
      setError(event.message);
  }

  async function connectMicrophone(lectureId: number, stream: MediaStream) {
    const socket = new WebSocket(
      `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/ws/lectures/${lectureId}`,
    );
    try {
      await new Promise<void>((resolve, reject) => {
        socket.onopen = () => resolve();
        socket.onerror = () =>
          reject(new Error("Local audio connection failed"));
      });
      socket.onmessage = (message) => {
        try {
          onAudioEvent(JSON.parse(message.data as string) as AudioEvent);
        } catch {
          setError(t("Invalid local audio event", "本地音频事件无效"));
        }
      };
      socket.onclose = () => {
        setPartial("");
        if (capture.current?.socket === socket) {
          capture.current.stream.getTracks().forEach((track) => track.stop());
          void capture.current.context.close();
          capture.current = null;
          setError(
            t(
              "Local audio connection closed. Pause and resume to reconnect before continuing.",
              "本地音频已断开，请暂停后恢复。",
            ),
          );
        }
      };
      const context = new AudioContext();
      await context.audioWorklet.addModule("/pcm-worklet.js");
      const source = context.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(context, "saidtwice-pcm-capture");
      node.port.onmessage = (event) => {
        if (socket.readyState !== WebSocket.OPEN) return;
        if (socket.bufferedAmount > 1_000_000) {
          setError(
            t(
              "Audio connection fell behind; pause and resume to avoid losing speech.",
              "音频处理滞后，请暂停后恢复。",
            ),
          );
          return;
        }
        socket.send(event.data as ArrayBuffer);
      };
      source.connect(node);
      node.connect(context.destination);
      capture.current = { stream, context, source, node, socket };
    } catch (issue) {
      stream.getTracks().forEach((track) => track.stop());
      socket.close();
      throw issue;
    }
  }

  async function stopCapture() {
    const current = capture.current;
    if (!current) return;
    capture.current = null;
    await new Promise<void>((resolve) => {
      const previous = current.node.port.onmessage;
      const timer = window.setTimeout(resolve, 1000);
      current.node.port.onmessage = (event) => {
        if (event.data === "flushed") {
          window.clearTimeout(timer);
          resolve();
          return;
        }
        previous?.call(current.node.port, event);
      };
      current.node.port.postMessage("flush");
    });
    current.node.port.onmessage = null;
    current.node.disconnect();
    current.source.disconnect();
    current.stream.getTracks().forEach((track) => track.stop());
    await current.context.close();
    if (current.socket.readyState === WebSocket.OPEN) {
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          current.socket.removeEventListener("message", finished);
          reject(new Error("Final transcript confirmation timed out"));
        }, 10_000);
        const finished = (message: MessageEvent) => {
          const event = JSON.parse(message.data as string) as AudioEvent;
          if (event.type === "flushed") {
            window.clearTimeout(timer);
            current.socket.removeEventListener("message", finished);
            resolve();
          }
        };
        current.socket.addEventListener("message", finished);
        current.socket.send("flush");
      }).finally(() => current.socket.close());
    }
  }

  async function start() {
    if (!course || !permission) {
      setError(
        t(
          "Confirm that capturing this audio or transcript is permitted.",
          "请确认已获得转写许可。",
        ),
      );
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    let stream: MediaStream | null = null;
    try {
      if (origin === "microphone") stream = await requestMicrophone();
      const created = await api.startLecture(course.id, {
        mode,
        origin,
        provider: mode === "discussion_support" ? provider : null,
        permission_confirmed: true,
        background: mode === "discussion_support" ? brief : "",
      });
      freshSession.current = created.id;
      setSession(created);
      setHistory((current) => [created, ...current]);
      setSegments([]);
      setQuestions([]);
      if (stream) {
        try {
          await connectMicrophone(created.id, stream);
        } catch (issue) {
          setSession(await api.endLecture(created.id));
          throw issue;
        }
      }
      setNotice("");
    } catch (issue) {
      stream?.getTracks().forEach((track) => track.stop());
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function pause() {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      await stopCapture();
      setSession(await api.pauseLecture(session.id));
      setNotice(
        t(
          "Captions paused. Finalized segments remain saved.",
          "已暂停字幕，已完成的转写已保存。",
        ),
      );
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function resume() {
    if (!session) return;
    setBusy(true);
    setError("");
    let stream: MediaStream | null = null;
    try {
      if (session.origin === "microphone") stream = await requestMicrophone();
      const resumed = await api.resumeLecture(session.id);
      setSession(resumed);
      setNotice("");
      if (stream) {
        try {
          await connectMicrophone(resumed.id, stream);
        } catch (issue) {
          setSession(await api.pauseLecture(resumed.id));
          throw issue;
        }
      }
    } catch (issue) {
      stream?.getTracks().forEach((track) => track.stop());
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function end() {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      await stopCapture();
      const ended = await api.endLecture(session.id);
      follow.current = false;
      if (transcriptRef.current) transcriptRef.current.scrollTop = 0;
      setSession(ended);
      setMode("captions_only");
      if (session.origin === "manual") setOrigin("microphone");
      setReviewTab("recap");
      setHighlight(null);
      setSettingUp(false);
      setHistory((current) =>
        current.map((item) => (item.id === ended.id ? ended : item)),
      );
      setPermission(false);
      setNotice("");
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function addFixture(event: FormEvent) {
    event.preventDefault();
    if (!session || !fixtureText.trim()) return;
    setBusy(true);
    setError("");
    try {
      const previous = segments.at(-1);
      const start_ms = previous?.end_ms ?? 0;
      const saved = await api.addFixtureSegment(session.id, {
        sequence: (previous?.sequence ?? 0) + 1,
        start_ms,
        end_ms: start_ms + fixtureSeconds * 1000,
        text: fixtureText.trim(),
      });
      setTotal((n) => n + 1);
      setSegments((current) => [...current.slice(-99), saved.segment]);
      if (saved.question)
        setQuestions((current) => [...current, saved.question!]);
      setFixtureText("");
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function transcriptPage(next: number) {
    if (!session || busy || session.status !== "ended") return;
    setBusy(true);
    try {
      const page = await api.transcript(session.id, next);
      setOffset(next);
      setTotal(page.total);
      setReviewSegment("");
      follow.current = false;
      if (transcriptRef.current) transcriptRef.current.scrollTop = 0;
      setSegments(page.items);
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function saveQuestion(saved: DiscussionQuestion) {
    if (saved.lecture_id !== activeSession.current) return;
    setQuestions((current) =>
      current.some((item) => item.id === saved.id)
        ? current.map((item) => (item.id === saved.id ? saved : item))
        : [...current, saved],
    );
  }
  async function queueReview(event: FormEvent) {
    event.preventDefault();
    if (!session || !reviewSegment || !reviewConcept) return;
    setBusy(true);
    setError("");
    try {
      await api.reviewTranscriptSegment(session.id, Number(reviewSegment), {
        concept_id: Number(reviewConcept),
        signal_type: reviewType,
        title: reviewTitle.trim(),
        rationale: reviewRationale.trim(),
      });
      setReviewSegment("");
      setReviewTitle("");
      setReviewRationale("");
      setNotice(
        t(
          "Transcript excerpt queued as an unverified E0 candidate. Review it in Office Hours evidence before accepting.",
          "该片段已加入待审，请在课程答疑的「课程证据」中核对。",
        ),
      );
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const elapsed = session
    ? (session.duration_ms ??
      Math.max(
        0,
        now -
          Date.parse(session.started_at) -
          session.paused_total_ms -
          (session.paused_at ? now - Date.parse(session.paused_at) : 0),
      ))
    : 0;
  if (course && !inference && !error)
    return (
      <Feedback as="p" tone="loading">
        {t("Loading classroom…", "正在载入课堂…")}
      </Feedback>
    );
  return (
    <>
      <PageHeading
        course={course}
        title={t("Live Classroom", "实时课堂")}
        className="classroom-heading"
        action={
          <div className="live-heading-actions">
            {((history.length > 0 && ended) ||
              (!session && history.length > 0)) &&
              !settingUp && (
                <label className="live-history">
                  {t("Saved sessions", "课堂记录")}
                  <Select
                    disabled={busy || (!!session && session.status !== "ended")}
                    value={session?.id ?? ""}
                    onChange={(event) => {
                      const next = history.find(
                        (item) => item.id === Number(event.target.value),
                      );
                      if (next) {
                        setNotice("");
                        setSession(next);
                      }
                    }}
                  >
                    {!session && (
                      <option value="">{t("New session", "新课堂")}</option>
                    )}
                    {history.map((item) => (
                      <option key={item.id} value={item.id}>
                        {new Date(item.started_at).toLocaleString(
                          t("en-US", "zh-CN"),
                        )}{" "}
                        ·{" "}
                        {t(
                          item.status,
                          {
                            ended: "已结束",
                            paused: "已暂停",
                            running: "进行中",
                          }[item.status],
                        )}
                        {item.origin === "fixture" &&
                          t(" · Fixture", " · 测试")}
                      </option>
                    ))}
                  </Select>
                </label>
              )}
            {session && !settingUp && (
              <span className="session-clock">
                {ended
                  ? t("Ended", "已结束")
                  : session.status === "paused"
                    ? t("Paused", "已暂停")
                    : t("Live", "上课中")}{" "}
                {session.origin !== "fixture" && "· " + clock(elapsed)}
              </span>
            )}
            {session && !settingUp && (
              <button
                className="button"
                aria-pressed={focusMode}
                onClick={() => setFocusMode((value) => !value)}
              >
                {focusMode
                  ? t("Exit focus mode", "退出专注")
                  : t("Focus mode", "专注模式")}
              </button>
            )}
            {ended && !settingUp && (
              <button
                className="button primary"
                onClick={() => {
                  setPermission(false);
                  setSettingUp(true);
                }}
              >
                {t("New session", "新课堂")}
              </button>
            )}
            {session && !ended && mode === "discussion_support" && (
              <button className="button" onClick={() => setPreparing(true)}>
                {brief
                  ? t("Class brief ✓", "课堂背景 ✓")
                  : t("Prepare class", "准备课堂")}
              </button>
            )}
            {session?.status === "running" && (
              <>
                {session.origin !== "manual" && (
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() => void pause()}
                  >
                    {t("Pause", "暂停")}
                  </button>
                )}
                <button
                  className="button danger"
                  disabled={busy}
                  onClick={() => void end()}
                >
                  {t("End class", "结束课堂")}
                </button>
              </>
            )}
            {session?.status === "paused" && (
              <>
                <button
                  className="button primary"
                  disabled={busy}
                  onClick={() => void resume()}
                >
                  {t("Resume", "继续")}
                </button>
                <button
                  className="button danger"
                  disabled={busy}
                  onClick={() => void end()}
                >
                  {t("End class", "结束课堂")}
                </button>
              </>
            )}
          </div>
        }
      />
      {!course ? (
        <EmptyState className="panel learning-empty">
          <h2>{t("Choose a course first", "请先选择课程")}</h2>
          <Link to="/courses">{t("Open Courses", "打开课程")}</Link>
        </EmptyState>
      ) : (
        <>
          {error && (
            <Feedback tone="error" className="error-banner">
              {error}
            </Feedback>
          )}
          {notice && <Feedback className="notice">{notice}</Feedback>}
          {(!session || settingUp) && (
            <div className="live-preparation">
              <ClassSetup
                {...setup}
                course={course}
                disabled={busy || permission}
                onReady={setBrief}
                onLoading={setLoadingContext}
                brief={brief}
                open={() => setPreparing(true)}
              >
                <div className="live-controls">
                  <label>
                    {t("Mode", "模式")}
                    <Select
                      value={mode}
                      onChange={(event) => {
                        setMode(event.target.value as Lecture["mode"]);
                        setPermission(false);
                        if (origin === "manual") setOrigin("microphone");
                      }}
                    >
                      <option value="captions_only">
                        {t("Captions only", "仅字幕")}
                      </option>
                      <option value="discussion_support">
                        {t("Discussion support", "讨论辅助")}
                      </option>
                    </Select>
                  </label>
                  {mode === "discussion_support" && (
                    <label>
                      {t("Provider", "模型工具")}
                      <Select
                        value={provider}
                        onChange={(event) =>
                          setProvider(event.target.value as typeof provider)
                        }
                      >
                        <option value="codex_cli">Codex CLI</option>
                        <option value="claude_cli">Claude CLI</option>
                      </Select>
                    </label>
                  )}
                  {(showFixtures || mode === "discussion_support") && (
                    <label>
                      {t("Input", "输入")}
                      <Select
                        value={origin}
                        onChange={(event) => {
                          setOrigin(event.target.value as Lecture["origin"]);
                          setPermission(false);
                        }}
                      >
                        <option value="microphone">
                          {t("Local microphone", "本机麦克风")}
                        </option>
                        {mode === "discussion_support" && (
                          <option value="manual">
                            {t("No microphone", "不使用麦克风")}
                          </option>
                        )}
                        {showFixtures && (
                          <option value="fixture">
                            {t("Labeled fixture text", "测试文本")}
                          </option>
                        )}
                      </Select>
                    </label>
                  )}
                </div>
                <div className="session-ready study-row">
                  <div className="session-consent">
                    {(!session || session.status === "ended") && (
                      <label className="live-permission">
                        <input
                          type="checkbox"
                          checked={permission}
                          onChange={(event) =>
                            setPermission(event.target.checked)
                          }
                        />
                        {origin === "manual"
                          ? t(
                              "I have permission to use AI in this discussion.",
                              "我已获准在本次讨论中使用 AI。",
                            )
                          : origin === "fixture"
                            ? t(
                                "I have permission to use this test transcript.",
                                "我有权使用这份测试转写。",
                              )
                            : t(
                                "I have permission to transcribe this session.",
                                "我已获准转写本次课堂。",
                              )}
                      </label>
                    )}
                    {origin === "microphone" && (
                      <div className="learning-notice">
                        {t(
                          "Local audio · not saved. Speaker labels are estimates.",
                          "音频仅在本机处理，不保存。说话人标签为估计。",
                        )}
                      </div>
                    )}
                  </div>
                  <div className="study-row">
                    {setup.slot?.canvas_url && (
                      <a
                        className="button"
                        href={setup.slot.canvas_url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {t("Open Canvas", "打开 Canvas")}
                      </a>
                    )}
                    {ended && (
                      <button
                        className="button"
                        onClick={() => {
                          setPermission(false);
                          setSettingUp(false);
                          setBrief("");
                        }}
                      >
                        {t("Cancel", "取消")}
                      </button>
                    )}
                    <button
                      className="button primary"
                      disabled={
                        busy ||
                        !permission ||
                        !inference ||
                        (loadingContext && mode === "discussion_support")
                      }
                      onClick={() => void start()}
                    >
                      {t("Start session", "开始课堂")}
                    </button>
                  </div>
                </div>
                {mode === "discussion_support" &&
                  (!session || session.status === "ended") &&
                  inference &&
                  (!inference.study_cli_enabled ||
                    !(provider === "codex_cli"
                      ? inference.codex_cli_found
                      : inference.claude_cli_found)) && (
                    <p className="learning-notice">
                      {!inference.study_cli_enabled
                        ? t(
                            "AI suggestions are off. Set STUDY_CLI_ENABLED=true in .env and restart the backend to enable requests.",
                            "AI 建议已关闭。在 .env 设置 STUDY_CLI_ENABLED=true 后重启后端可启用请求。",
                          )
                        : t(
                            "This CLI is unavailable. Choose another provider or use captions only.",
                            "该工具不可用，请选择其他工具或仅使用字幕。",
                          )}
                    </p>
                  )}
              </ClassSetup>
            </div>
          )}
          {preparing && (
            <ClassBrief
              course={course.id}
              provider={provider}
              lecture={session?.status !== "ended" ? session?.id : undefined}
              initial={brief}
              discussion={mode === "discussion_support"}
              onSave={setBrief}
              onClose={() => setPreparing(false)}
            />
          )}
          {session && !settingUp && (
            <div className={"live-grid" + (ended ? " is-ended" : "")}>
              {session?.origin !== "manual" && (
                <div className="live-column">
                  <section className="panel live-transcript">
                    <header>
                      <h2>
                        {ended
                          ? t("Transcript", "课堂转写")
                          : t("Live transcript", "实时转写")}
                      </h2>
                      {session && (
                        <button
                          className="button translate-button"
                          aria-pressed={captions.enabled}
                          disabled={captions.pending}
                          onClick={() => void captions.toggle()}
                        >
                          {captions.pending
                            ? t("Loading…", "载入中…")
                            : captions.enabled
                              ? t("Hide translation", "隐藏翻译")
                              : t("Translate · 中文", "翻译 · 中文")}
                        </button>
                      )}
                      <span>
                        {session?.origin === "fixture"
                          ? t("Fixture text · not ASR", "测试文字 · 无语音识别")
                          : t("Local ASR · original speech", "本地语音识别")}
                      </span>
                    </header>
                    <div
                      key={offset}
                      className={"live-transcript-body " + pageTurn}
                      ref={transcriptRef}
                    >
                      {captions.issue && (
                        <Feedback as="p">{captions.issue}</Feedback>
                      )}{" "}
                      {segments.length ? (
                        segments.map((item) => (
                          <div
                            key={item.id}
                            tabIndex={-1}
                            data-turn={item.id}
                            className={
                              "live-segment" +
                              (highlight === item.id
                                ? " transcript-target"
                                : "")
                            }
                          >
                            <div className="turn-meta">
                              <small>
                                {clock(item.start_ms)}{" "}
                                {item.speaker ||
                                  (item.source_kind === "fixture" ? "" : "")}
                              </small>
                            </div>
                            <p>{item.text}</p>
                            <SlideRegion
                              open={
                                captions.enabled &&
                                !!captions.translations[item.id]
                              }
                            >
                              {captions.translations[item.id] && (
                                <p lang="zh" className="live-translation">
                                  {captions.translations[item.id]}
                                </p>
                              )}
                            </SlideRegion>
                          </div>
                        ))
                      ) : (
                        <EmptyState
                          as="div"
                          variant="inline"
                          className="live-empty"
                        >
                          {session?.status === "running"
                            ? t(
                                "Listening for finalized speech…",
                                "等待完整发言…",
                              )
                            : session?.status === "ended"
                              ? t(
                                  "No transcript was finalized in this session.",
                                  "本节课没有保存转写。",
                                )
                              : t(
                                  "Start an authorized local session.",
                                  "获得许可后开始本地转写。",
                                )}
                        </EmptyState>
                      )}
                      {partial && (
                        <div className="live-partial">
                          <small>
                            {t("Partial · may change", "临时字幕 · 可能变化")}
                          </small>
                          <p>{partial}</p>
                        </div>
                      )}
                    </div>
                    <footer>
                      {total > 100 && session?.status === "ended" && (
                        <button
                          className="button compact"
                          disabled={busy || offset + 100 >= total}
                          onClick={() => void transcriptPage(offset + 100)}
                        >
                          {t("Earlier", "更早")}
                        </button>
                      )}
                      <span>
                        {total > 100 &&
                          `${Math.max(1, total - offset - segments.length + 1)}–${total - offset} / `}
                        {total}{" "}
                        {t(total === 1 ? "excerpt" : "excerpts", "段已保存")}
                      </span>
                      {total > 100 && session?.status === "ended" && (
                        <button
                          className="button compact"
                          disabled={busy || offset === 0}
                          onClick={() => void transcriptPage(offset - 100)}
                        >
                          {t("Later", "更晚")}
                        </button>
                      )}
                      {session?.status === "running" &&
                        session.origin === "fixture" && (
                          <form onSubmit={(event) => void addFixture(event)}>
                            <label>
                              {t("Fixture utterance", "测试发言")}
                              <TextArea
                                required
                                rows={2}
                                value={fixtureText}
                                onChange={(event) =>
                                  setFixtureText(event.target.value)
                                }
                                placeholder={t(
                                  "Typed test text, clearly labeled as fixture",
                                  "输入明确标注的测试文本",
                                )}
                              />
                            </label>
                            <label>
                              {t("Seconds", "秒")}
                              <Input
                                type="number"
                                min={1}
                                max={60}
                                value={fixtureSeconds}
                                onChange={(event) =>
                                  setFixtureSeconds(Number(event.target.value))
                                }
                              />
                            </label>
                            <button
                              className="button primary"
                              disabled={busy || !fixtureText.trim()}
                            >
                              {t("Save finalized fixture text", "保存测试文本")}
                            </button>
                          </form>
                        )}
                    </footer>
                  </section>
                </div>
              )}
              {session &&
                (session.mode === "discussion_support" ||
                  session.status === "ended") && (
                  <div
                    className={
                      "live-column" + (ended ? " review-pane panel" : "")
                    }
                  >
                    {ended && (
                      <>
                        <Tabs
                          as="nav"
                          className="review-tabs"
                          aria-label={t("After class", "课后复习")}
                        >
                          {[
                            ["recap", t("Recap", "课堂重点")],
                            ...(hasDiscussion
                              ? [["discussion", t("Discussion", "课堂讨论")]]
                              : []),
                            ...(session.origin === "manual"
                              ? []
                              : [["evidence", t("Evidence", "核对证据")]]),
                          ].map(([key, name]) => (
                            <button
                              key={key}
                              aria-pressed={reviewTab === key}
                              onClick={() => setReviewTab(key)}
                            >
                              {name}
                            </button>
                          ))}
                        </Tabs>
                        <div
                          hidden={reviewTab !== "recap"}
                          className="recap-host"
                        >
                          <ClassRecap
                            key={session.id}
                            lecture={session}
                            total={total}
                            locate={locate}
                          />
                        </div>
                      </>
                    )}
                    {session.mode === "discussion_support" &&
                      (!ended || reviewTab === "discussion") && (
                        <DiscussionPanel
                          key={session.id}
                          lecture={session}
                          brief={brief}
                          segments={segments}
                          questions={questions}
                          onSaved={saveQuestion}
                        />
                      )}
                    {session.status === "ended" && reviewing && (
                      <section className="panel live-after">
                        <header>
                          <h2>{t("After class", "课后复核")}</h2>
                        </header>
                        <p>
                          {t(
                            "Review the transcript against the lecture before using it as evidence.",
                            "用作证据前请对照课程核实转写。",
                          )}
                        </p>
                        {segments.length > 0 && (
                          <form
                            className="live-review"
                            onSubmit={(event) => void queueReview(event)}
                          >
                            <h3>
                              {t(
                                "Queue a transcript excerpt for review",
                                "选择片段复核",
                              )}
                            </h3>
                            <label>
                              {t("Finalized excerpt", "已完成的转写")}
                              <Select
                                required
                                value={reviewSegment}
                                onChange={(event) =>
                                  setReviewSegment(event.target.value)
                                }
                              >
                                <option value="">
                                  {t("Choose an excerpt", "选择片段")}
                                </option>
                                {segments.map((item) => (
                                  <option key={item.id} value={item.id}>
                                    {clock(item.start_ms)}{" "}
                                    {item.text.slice(0, 90)}
                                  </option>
                                ))}
                              </Select>
                            </label>
                            <label>
                              {t("Related concept", "关联概念")}
                              <Select
                                required
                                value={reviewConcept}
                                onChange={(event) =>
                                  setReviewConcept(event.target.value)
                                }
                              >
                                <option value="">
                                  {t("Choose a concept", "选择概念")}
                                </option>
                                {graph?.nodes.map((node) => (
                                  <option key={node.id} value={node.id}>
                                    {label(node.title)}
                                  </option>
                                ))}
                              </Select>
                            </label>
                            <label>
                              {t("Interpretation type", "解读类型")}
                              <Select
                                value={reviewType}
                                onChange={(event) =>
                                  setReviewType(
                                    event.target
                                      .value as ProfessorSignal["signal_type"],
                                  )
                                }
                              >
                                <option value="lecture_emphasis">
                                  {t("Lecture emphasis", "课堂强调")}
                                </option>
                                <option value="reasoning_pattern">
                                  {t("Reasoning pattern", "推理方式")}
                                </option>
                                <option value="answer_expectation">
                                  {t("Answer expectation", "作答要求")}
                                </option>
                                <option value="exam_related">
                                  {t("Exam related", "考试相关")}
                                </option>
                                <option value="reading_based">
                                  {t("Reading based", "阅读内容")}
                                </option>
                              </Select>
                            </label>
                            <label>
                              {t("Short title", "标题")}
                              <Input
                                required
                                maxLength={240}
                                value={reviewTitle}
                                onChange={(event) =>
                                  setReviewTitle(event.target.value)
                                }
                              />
                            </label>
                            <label>
                              {t("Why this excerpt matters", "为什么重要")}
                              <TextArea
                                required
                                maxLength={5000}
                                rows={3}
                                value={reviewRationale}
                                onChange={(event) =>
                                  setReviewRationale(event.target.value)
                                }
                              />
                            </label>
                            <button
                              className="button"
                              disabled={
                                busy || !reviewSegment || !reviewConcept
                              }
                            >
                              {t("Queue E0 candidate", "提交复核")}
                            </button>
                          </form>
                        )}
                        <Link to="/lens?view=evidence">
                          {t("Review evidence", "查看课程证据")}
                        </Link>
                      </section>
                    )}
                  </div>
                )}
            </div>
          )}
        </>
      )}
    </>
  );
}
