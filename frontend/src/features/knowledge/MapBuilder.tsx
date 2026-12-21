import { LayerLink } from "../../shared/ui/design/LayerLink";
import { useLayerClose } from "../../shared/ui/dismiss";
import { Feedback } from "../../shared/ui/design/Information";
import { Network } from "lucide-react";
import { Depth, GuideLesson } from "./StudyGuide";
import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { StudyText, useLanguage } from "../../shared/ui/Language";
import {
  CliSelect,
  SourcePicker,
  StudyDialog,
  useConfirmSend,
} from "../../shared/ui/StudyInputs";
import {
  studyAI,
  type MapReview,
  type Provider,
} from "../../shared/api/studyAI";
import { Locator } from "../../shared/ui/Locator";

export function MapBuilder({
  course,
  refresh,
}: {
  course: number;
  refresh: (n: number) => void;
}) {
  const { t } = useLanguage(),
    confirmSend = useConfirmSend();
  const { state } = useLocation();
  const source = state?.course === course ? state.reviewSource : null;
  const [provider, setProvider] = useState<Provider>("codex_cli"),
    [ids, setIds] = useState<number[]>(source ? [source] : []);
  const [review, setReview] = useState<MapReview>({}),
    [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [selecting, setSelecting] = useState(false);
  async function show() {
    setOpen(true);
    setBusy(true);
    setError("");
    try {
      const r = await studyAI.review(course);
      setReview(r);
      setSelecting(!r.draft || !!source);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function run() {
    if (
      !(await confirmSend(
        provider,
        t(
          `One request for the map, topic notes and classroom evidence. Send saved transcripts in full, other excerpts and Canvas criteria from ${ids.length} sources. Evidence becomes available to Professor Insights after you accept the preview. The overview stays unchanged.`,
          `一次生成地图、主题笔记和课堂证据。发送所选 ${ids.length} 份资料中的已保存课堂转写全文、其他节选和 Canvas 评分标准。确认加入地图后，教授分析可复用课堂证据，当前总览保持不变。`,
        ),
      ))
    )
      return;
    setBusy(true);
    setError("");
    try {
      setReview(await studyAI.generate(course, provider, ids));
      setSelecting(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const layer = useLayerClose(() => setOpen(false));
  async function apply() {
    if (!review.token) return;
    setBusy(true);
    setError("");
    try {
      const r = await studyAI.apply(course, review.token);
      await layer.finish(() => {
        setOpen(false);
        setReview({});
        setIds([]);
        refresh(r.added);
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const draft = review.draft;
  const [reading, setReading] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const missing =
    draft?.priorities?.filter(
      (p) => p.depth !== "brief" && !draft.nodes.some((n) => n.id === p.node),
    ) ?? [];
  const topic = draft?.nodes.find((n) => n.id === reading);
  const cue = reading ? draft?.cues?.find((c) => c.node === reading) : null;
  return (
    <>
      <button className="button primary" onClick={show}>
        <Network aria-hidden />
        {t("Generate map", "生成地图")}
      </button>
      {open && (
        <StudyDialog
          title={t("Course map", "课程地图")}
          ref={layer.ref}
          busy={busy}
          onClose={() => setOpen(false)}
        >
          {selecting ? (
            <>
              <p>
                {t(
                  "Include the syllabus, class reviews and assignment criteria. Saved class transcripts are sent in full. Exclude private work and restricted assessments.",
                  "建议选入大纲、课堂回顾与作业评分要求。已保存的课堂转写会完整发送。请排除个人作品和受限考核。",
                )}
              </p>
              <SourcePicker course={course} selected={ids} change={setIds} />
              {review.goals?.length || review.gaps?.length ? (
                <div className="study-preview">
                  {review.goals?.length ? (
                    <>
                      <strong>{t("Learning goals", "学习目标")}</strong>
                      {review.goals.map((s, i) => (
                        <p key={i}>
                          <StudyText en={s} zh={review.goals_zh?.[i]} />
                        </p>
                      ))}
                    </>
                  ) : null}
                  {review.gaps?.length ? (
                    <>
                      <strong>{t("Evidence gaps", "证据缺口")}</strong>
                      {review.gaps.map((s, i) => (
                        <p key={i}>
                          <StudyText en={s} zh={review.gaps_zh?.[i]} />
                        </p>
                      ))}
                    </>
                  ) : null}
                </div>
              ) : null}
              <footer className="study-row">
                <CliSelect value={provider} onChange={setProvider} />
                {draft && (
                  <button
                    className="button"
                    onClick={() => setSelecting(false)}
                  >
                    {t("Back to preview", "返回预览")}
                  </button>
                )}
                <button
                  className="button primary"
                  disabled={!ids.length || ids.length > 150 || busy}
                  onClick={run}
                >
                  {t("Generate preview", "生成预览")}
                </button>
              </footer>
            </>
          ) : (
            draft && (
              <>
                <strong>
                  {draft.groups.length}{" "}
                  {t(draft.groups.length === 1 ? "theme" : "themes", "个主题")}{" "}
                  · {draft.nodes.length}{" "}
                  {t(
                    draft.nodes.length === 1 ? "concept" : "concepts",
                    "个概念",
                  )}{" "}
                  · {draft.edges.length}{" "}
                  {t(draft.edges.length === 1 ? "link" : "links", "条关系")} ·{" "}
                  {draft.routes.length}{" "}
                  {t(draft.routes.length === 1 ? "route" : "routes", "条路线")}
                </strong>
                <div className="study-preview">
                  {topic && (
                    <StudyDialog
                      title={t("Study preview", "复习预览")}
                      onClose={() => {
                        setReading(null);
                        setShowSource(false);
                      }}
                    >
                      <div className="original-copy">
                        <div className="review-title">
                          <strong>
                            <StudyText en={topic.title} zh={topic.title_zh} />
                          </strong>
                          {cue && (
                            <button
                              className="button"
                              onClick={() => setShowSource(true)}
                            >
                              {t("Sources", "原文")}
                            </button>
                          )}
                        </div>
                        <p>
                          <StudyText en={topic.meaning} zh={topic.meaning_zh} />
                        </p>
                        {cue && (
                          <p>
                            <StudyText en={cue.question} zh={cue.question_zh} />
                          </p>
                        )}
                        {topic.guide && (
                          <GuideLesson
                            guide={{ ...topic.guide, supplement: topic.parts }}
                          />
                        )}
                        {cue && showSource && (
                          <StudyDialog
                            title={t("Sources", "原文")}
                            onClose={() => setShowSource(false)}
                          >
                            <div className="original-copy">
                              <strong>{review.sources?.[cue.passage]}</strong>
                              <p>{cue.quote}</p>
                            </div>
                          </StudyDialog>
                        )}
                      </div>
                    </StudyDialog>
                  )}
                  {missing.length > 0 && (
                    <section>
                      <h3>{t("Missing from this map", "地图未覆盖的重点")}</h3>
                      {missing.map((p) => (
                        <p key={p.node}>
                          <StudyText {...p.concept} />
                        </p>
                      ))}
                    </section>
                  )}
                  {draft.groups.map((g) => (
                    <section key={g.id}>
                      <h3>
                        <StudyText en={g.name} zh={g.name_zh} />
                      </h3>
                      {draft.nodes
                        .filter((n) => n.group === g.id)
                        .map((n) => (
                          <article key={n.id}>
                            {n.guide && <Depth guide={n.guide} />}
                            <b>
                              <StudyText en={n.title} zh={n.title_zh} />
                            </b>
                            <p>
                              {n.guide ? (
                                <StudyText {...n.guide.reason} />
                              ) : (
                                <StudyText en={n.meaning} zh={n.meaning_zh} />
                              )}
                            </p>
                            <button
                              className="button"
                              onClick={() => setReading(n.id)}
                            >
                              {t("Review concept", "复习概念")}
                            </button>
                          </article>
                        ))}
                    </section>
                  ))}
                  {!!draft.insights?.length && (
                    <>
                      <h3>
                        {t("Topic notes · AI draft", "主题笔记 · AI 草稿")}
                      </h3>
                      {draft.insights.map((item, i) => (
                        <section key={i}>
                          <strong>
                            <StudyText {...item.title} />
                          </strong>
                          <p>
                            <StudyText {...item.expectation} />
                          </p>
                          <p>
                            <StudyText {...item.check} />
                          </p>
                          <p>
                            <StudyText {...item.limit} />
                          </p>
                          {item.citations.map((ref, j) => (
                            <p key={j}>
                              <small>
                                {review.sources?.[ref.passage]} · “{ref.quote}”
                              </small>
                            </p>
                          ))}
                        </section>
                      ))}
                    </>
                  )}
                  {draft.goals.length > 0 && (
                    <h3>{t("Learning goals", "学习目标")}</h3>
                  )}
                  {draft.goals.map((s, i) => (
                    <p key={i}>
                      <StudyText en={s} zh={draft.goals_zh?.[i]} />
                    </p>
                  ))}
                  {draft.routes.length > 0 && (
                    <h3>{t("Reasoning routes", "推理路线")}</h3>
                  )}
                  {draft.routes.map((r) => (
                    <p key={r.question}>
                      <StudyText en={r.question} zh={r.question_zh} />
                    </p>
                  ))}
                  {draft.gaps.length > 0 && (
                    <h3>{t("Evidence gaps", "证据缺口")}</h3>
                  )}
                  {draft.gaps.map((s, i) => (
                    <p key={i}>
                      <StudyText en={s} zh={draft.gaps_zh?.[i]} />
                    </p>
                  ))}
                </div>
                {!!draft.teaching?.length && (
                  <p>
                    {t(
                      `Professor Insights can reuse ${draft.teaching.length} classroom ${draft.teaching.length === 1 ? "sequence" : "sequences"} after you save.`,
                      `课堂证据 · 保存后，教授分析可复用 ${draft.teaching.length} 组教学片段。`,
                    )}
                  </p>
                )}
                <small>
                  {t(
                    "AI suggestions · Save questions in Office Hours evidence as unverified. Existing notes stay intact.",
                    "AI 建议 · 问题作为待核实线索保存到「课程证据」，保留已有笔记。",
                  )}
                </small>
                <footer className="study-row">
                  <button className="button" onClick={() => setSelecting(true)}>
                    {t("Choose sources", "重新选资料")}
                  </button>
                  <button
                    className="button primary"
                    disabled={busy}
                    onClick={apply}
                  >
                    {t("Add to Knowledge", "加入知识地图")}
                  </button>
                </footer>
              </>
            )
          )}
          {busy && (
            <Feedback as="p">
              {t("Preparing your map…", "正在准备地图…")}
            </Feedback>
          )}
          {error && (
            <Feedback as="p" tone="error">
              {error}
            </Feedback>
          )}
        </StudyDialog>
      )}
    </>
  );
}
export function ExtraSources({
  course,
  concept,
}: {
  course: number;
  concept: number;
}) {
  const [items, setItems] = useState<
    Awaited<ReturnType<typeof studyAI.references>>
  >([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    studyAI
      .references(course, concept)
      .then((v) => {
        if (active && Array.isArray(v)) setItems(v);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [course, concept]);
  return (
    <>
      {items.map((x) => (
        <p key={x.id}>
          <LayerLink
            to={`/materials?material=${x.material_id}&passage=${x.id}&locator=${x.locator_index}`}
          >
            {x.title} ·{" "}
            <Locator kind={x.locator_kind} index={x.locator_index} />
          </LayerLink>
        </p>
      ))}
      {error && (
        <Feedback as="small" tone="error">
          {error}
        </Feedback>
      )}
    </>
  );
}
