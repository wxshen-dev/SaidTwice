import { useLayerClose } from "../../shared/ui/dismiss";
import { StarRating } from "../../shared/ui/design/Reading";
import { Feedback } from "../../shared/ui/design/Information";
import { Tabs } from "../../shared/ui/design/Tabs";
import {
  ArrowRight,
  Check,
  Clock3,
  Presentation,
  RefreshCw,
} from "lucide-react";
import { StudyDialog } from "../../shared/ui/StudyInputs";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import {
  studyAI,
  type Recap,
  type SlideNote,
  type Provider,
} from "../../shared/api/studyAI";
import { StudyText, useLanguage } from "../../shared/ui/Language";
import { CliSelect, useConfirmSend } from "../../shared/ui/StudyInputs";
import type { Lecture } from "../../shared/api";

export function ClassRecap({
  lecture,
  total,
  locate,
}: {
  lecture: Lecture;
  total: number;
  locate: (id: number) => boolean;
}) {
  const { t } = useLanguage(),
    confirmSend = useConfirmSend();
  const [provider, setProvider] = useState<Provider>(
    lecture.provider ?? "codex_cli",
  );
  const [recap, setRecap] = useState<Recap | null>(null),
    [busy, setBusy] = useState(true),
    [error, setError] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const [includeTranscript, setIncludeTranscript] = useState(false);
  const [slides, setSlides] = useState<SlideNote[]>([]);
  const [slideIds, setSlideIds] = useState<number[]>([]);
  const [moreSlides, setMoreSlides] = useState(false);
  const [slideText, setSlideText] = useState("");
  useEffect(() => {
    let active = true;
    setIncludeTranscript(false);
    studyAI
      .notes(lecture.id)
      .then(({ recap, slides, more_slides }) => {
        if (!active) return;
        setRecap(recap);
        setSlides(slides);
        setSlideIds(slides.map((s) => s.id));
        setMoreSlides(more_slides);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [lecture.id]);
  const layer = useLayerClose(() => setRegenerate(false));
  async function run() {
    if (
      !(await confirmSend(
        provider,
        [
          total
            ? t("Full class transcript with times", "带时间的完整课堂转写")
            : "",
          slideIds.length
            ? t(
                `Text from ${slideIds.length} screenshot(s)`,
                `${slideIds.length} 张截图的识别文字`,
              )
            : "",
          t("No audio or original images.", "不含音频或原图。"),
        ]
          .filter(Boolean)
          .join(" · "),
      ))
    )
      return;
    setBusy(true);
    setError("");
    try {
      const next = await studyAI.summarize(lecture.id, provider, slideIds);
      await layer.finish(() => {
        setRecap(next);
        setSelected([]);
        setPriority(0);
        setRegenerate(false);
        list.current?.scrollTo(0, 0);
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function accept() {
    if (!recap) return;
    setBusy(true);
    setError("");
    try {
      setRecap(
        await studyAI.accept(
          lecture.id,
          recap.token,
          selected,
          includeTranscript,
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const [priority, setPriority] = useState(0);
  const [source, setSource] = useState<Recap["highlights"][number] | null>(
    null,
  );
  const [regenerate, setRegenerate] = useState(false);
  const saved = !!recap?.material_id;
  const levels = [3, 2, 1].filter((level) =>
    recap?.highlights.some((p) => p.stars === level),
  );
  const names = [
    t("All priorities", "全部重点"),
    t("Detail", "细节"),
    t("Explanation", "理解"),
    t("Key idea", "核心"),
  ];
  const list = useRef<HTMLDivElement>(null);
  const config = (
    <>
      {slides.length > 0 && (
        <fieldset className="recap-slides" disabled={busy}>
          <legend>
            {t(
              "Screenshot text · check before sharing",
              "截图识别文字 · 发送前核对",
            )}
          </legend>
          {moreSlides && (
            <small>{t("Latest 50 screenshots", "最近 50 张截图")}</small>
          )}
          {slides.map((s) => (
            <label key={s.id}>
              <input
                type="checkbox"
                checked={slideIds.includes(s.id)}
                onChange={(e) =>
                  setSlideIds(
                    e.target.checked
                      ? [...slideIds, s.id]
                      : slideIds.filter((id) => id !== s.id),
                  )
                }
              />
              <span>{s.text}</span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="study-row recap-config">
        <CliSelect value={provider} onChange={setProvider} />
        <button
          className="button primary"
          disabled={(!total && !slideIds.length) || busy}
          onClick={run}
        >
          {busy
            ? t("Summarizing…", "总结中…")
            : recap
              ? t("Regenerate", "重新总结")
              : t("Summarize", "总结课堂")}
        </button>
      </div>
    </>
  );
  return (
    <section className="class-review">
      {error && (
        <Feedback as="p" tone="error">
          {error}
        </Feedback>
      )}
      {!recap ? (
        <div className="recap-setup">
          {total || slides.length ? (
            config
          ) : (
            <p>
              {busy
                ? t("Loading…", "加载中…")
                : t(
                    "No transcript or readable screenshot text to review.",
                    "本次没有可总结的转写或截图文字。",
                  )}
            </p>
          )}
        </div>
      ) : (
        <>
          <div className="recap-toolbar">
            <span>{t("Review priority", "复习优先级")}</span>
            <Tabs className="recap-tabs" role="group" aria-label={names[0]}>
              {[0, ...levels].map((n) => (
                <button
                  key={n}
                  aria-pressed={priority === n}
                  onClick={() => {
                    setPriority(n);
                    list.current?.scrollTo(0, 0);
                  }}
                >
                  {n ? names[n] : t("All", "全部")}{" "}
                  <b>
                    {n
                      ? recap.highlights.filter((p) => p.stars === n).length
                      : recap.highlights.length}
                  </b>
                </button>
              ))}
            </Tabs>
          </div>
          {recap.sampled && (
            <small>
              {t(
                "Based on excerpts across the session.",
                "根据整节课的节选生成。",
              )}
            </small>
          )}
          <div className="recap-items" ref={list}>
            {recap.highlights.map((p, i) =>
              priority && p.stars !== priority ? null : (
                <article key={i} className="recap-entry">
                  <div className="recap-entry-head">
                    <label>
                      {!saved && (
                        <input
                          type="checkbox"
                          checked={selected.includes(i)}
                          onChange={(e) =>
                            setSelected(
                              e.target.checked
                                ? [...selected, i]
                                : selected.filter((id) => id !== i),
                            )
                          }
                        />
                      )}
                      <strong>
                        {recap.selected &&
                          recap.selected.length !== recap.highlights.length &&
                          recap.selected.includes(i) && (
                            <Check
                              className="icon-inline"
                              aria-label={t("Saved", "已保存")}
                            />
                          )}
                        <StudyText en={p.title} zh={p.title_zh} />
                      </strong>
                    </label>
                    <div className="recap-locators">
                      {p.slide_text && (
                        <button
                          type="button"
                          className="button quiet icon-only class-locator slide-source"
                          title={t("View screenshot text", "查看截图识别文字")}
                          aria-label={t(
                            "View screenshot text",
                            "查看截图识别文字",
                          )}
                          onClick={() => setSlideText(p.slide_text!)}
                        >
                          <Presentation className="icon-tool" />
                        </button>
                      )}
                      {p.start_ms !== null && p.segment_id !== null ? (
                        <button
                          className="text-action class-locator recap-time"
                          title={t("Show transcript", "查看原文")}
                          aria-label={
                            t("Show transcript at ", "查看转写原文 ") +
                            new Date(p.start_ms).toISOString().slice(11, 19)
                          }
                          onClick={() => {
                            if (p.segment_id !== null && !locate(p.segment_id))
                              setSource(p);
                          }}
                        >
                          <Clock3 className="icon-fine" />
                          {new Date(p.start_ms)
                            .toISOString()
                            .slice(p.start_ms < 3600000 ? 14 : 11, 19)}
                        </button>
                      ) : null}
                    </div>
                    <StarRating
                      className="recap-rating"
                      total={3}
                      value={p.stars}
                      label={names[p.stars] + " " + p.stars + "/3"}
                    />
                  </div>
                  <p>
                    <StudyText en={p.takeaway} zh={p.takeaway_zh} />
                  </p>
                  <div className="recap-why">
                    <StudyText en={p.reason} zh={p.reason_zh} />
                  </div>
                </article>
              ),
            )}
          </div>
          <footer className="study-row recap-footer">
            {!saved && recap.total > 0 && (
              <label>
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={includeTranscript}
                  onChange={(e) => setIncludeTranscript(e.target.checked)}
                />{" "}
                {t(
                  "Include full transcript in local materials",
                  "完整转写一并存入本地资料",
                )}
              </label>
            )}
            {saved ? (
              <>
                <small>
                  {recap.selected?.length}{" "}
                  {recap.includes_transcript
                    ? t(
                        "highlights + full transcript",
                        "条重点及完整转写已保存",
                      )
                    : t("saved as a map source", "条已保存为地图素材")}
                </small>
                <Link
                  to="/knowledge"
                  state={{
                    reviewSource: recap.material_id,
                    course: lecture.course_id,
                  }}
                >
                  {t("Open Knowledge", "前往知识地图")}{" "}
                  <ArrowRight className="icon-inline" />
                </Link>
              </>
            ) : (
              <>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => setRegenerate(true)}
                >
                  <RefreshCw className="icon-inline" />
                  {t("Regenerate", "重新总结")}
                </button>
                <button
                  className="button primary"
                  disabled={busy || !selected.length}
                  onClick={accept}
                >
                  {t("Save as map source", "保存为地图素材")} ({selected.length}
                  )
                </button>
              </>
            )}
          </footer>
        </>
      )}
      {slideText && (
        <StudyDialog
          title={t("Screenshot text · AI transcription", "截图文字 · AI 识别")}
          onClose={() => setSlideText("")}
        >
          <p style={{ whiteSpace: "pre-wrap" }}>{slideText}</p>
        </StudyDialog>
      )}
      {source && source.start_ms !== null && (
        <StudyDialog
          title={
            t("Transcript", "转写原文") +
            " · " +
            new Date(source.start_ms).toISOString().slice(11, 19)
          }
          onClose={() => setSource(null)}
        >
          <p>{source.excerpt}</p>
        </StudyDialog>
      )}
      {regenerate && (
        <StudyDialog
          title={t("Replace this recap?", "替换当前总结？")}
          ref={layer.ref}
          busy={busy}
          onClose={() => setRegenerate(false)}
        >
          <p>
            {t(
              "Your selections will reset when the new recap is ready.",
              "新总结生成后会重置勾选。",
            )}
          </p>
          {config}
          {error && (
            <Feedback as="p" tone="error">
              {error}
            </Feedback>
          )}
        </StudyDialog>
      )}
    </section>
  );
}
