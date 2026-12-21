import { Feedback } from "../../shared/ui/design/Information";
import { Input, Select, TextArea } from "../../shared/ui/design/Fields";
import {useMapText} from "../../shared/ui/MapLanguage";
import { useLanguage } from "../../shared/ui/Language";
import { useEffect, useState, type FormEvent } from "react";
import {
  api,
  type Course,
  type Graph,
  type GraphRoute,
} from "../../shared/api";

type DraftStep = { concept_id: number; guidance: string };

export function RouteEditor({
  course,
  graph,
  selectedConceptId,
  onSaved,
}: {
  course: Course;
  graph: Graph;
  selectedConceptId: number | null;
  onSaved: (id: number | null) => void;
}) {
  const { t } = useLanguage();
  const {label}=useMapText();

  const [routeId, setRouteId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [question, setQuestion] = useState("");
  const [steps, setSteps] = useState<DraftStep[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function load(route: GraphRoute | null) {
    setRouteId(route?.id ?? null);
    setTitle(route?.title ?? "");
    setQuestion(route?.question ?? "");
    setSteps(
      route?.steps.map((step) => ({
        concept_id: step.concept_id,
        guidance: step.guidance,
      })) ??
        (selectedConceptId
          ? [
              { concept_id: selectedConceptId, guidance: "" },
              { concept_id: 0, guidance: "" },
            ]
          : []),
    );
    setError("");
  }

  useEffect(() => {
    load(null);
  }, [course.id]);

  function changeStep(index: number, patch: Partial<DraftStep>) {
    setSteps((current) =>
      current.map((step, position) =>
        position === index ? { ...step, ...patch } : step,
      ),
    );
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (
      !title.trim() ||
      steps.length < 2 ||
      steps.some((step) => !step.concept_id)
    )
      return;
    setBusy(true);
    setError("");
    try {
      const payload = {
        title: title.trim(),
        question: question.trim() || null,
        steps,
      };
      const saved = routeId
        ? await api.updateRoute(course.id, routeId, payload)
        : await api.createRoute(course.id, {
            ...payload,
            question: payload.question ?? undefined,
            position: graph.routes.length + 1,
          });
      setRouteId(saved.id);
      onSaved(saved.id);
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (routeId === null) return;
    setBusy(true);
    setError("");
    try {
      await api.deleteRoute(course.id, routeId);
      load(null);
      onSaved(null);
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="graph-route-editor"
      aria-label={t("Reasoning route editor", "编辑路线")}
    >
      <h3>{t("Reasoning routes", "推理路线")}</h3>
      <p>{t("At least two concepts required.", "至少选择两个概念。")}</p>
      <label>
        {t("Route to edit", "选择路线")}
        <Select
          value={routeId ?? ""}
          onChange={(event) =>
            load(
              graph.routes.find(
                (route) => route.id === Number(event.target.value),
              ) ?? null,
            )
          }
        >
          <option value="">{t("New route", "新路线")}</option>
          {graph.routes.map((route) => (
            <option key={route.id} value={route.id}>
              {label(route.title)}
            </option>
          ))}
        </Select>
      </label>
      <form onSubmit={(event) => void save(event)}>
        <label>
          {t("Route title", "路线标题")}
          <Input
            required
            maxLength={240}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label>
          {t("Question or goal", "问题或目标")}
          <TextArea
            rows={2}
            maxLength={2000}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
          />
        </label>
        <div className="graph-section-title">
          {t("ORDERED STEPS", "推理步骤")}
        </div>
        {steps.map((step, index) => (
          <div className="route-edit-step" key={index}>
            <b>{index + 1}</b>
            <Select
              aria-label={t(
                `Concept for step ${index + 1}`,
                `第 ${index + 1} 步概念`,
              )}
              value={step.concept_id || ""}
              onChange={(event) =>
                changeStep(index, { concept_id: Number(event.target.value) })
              }
              required
            >
              <option value="">{t("Choose concept", "选择概念")}</option>
              {graph.nodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {label(node.title)}
                </option>
              ))}
            </Select>
            <Input
              aria-label={`Guidance for step ${index + 1}`}
              placeholder={t("Reasoning guidance", "推理提示")}
              maxLength={4000}
              value={step.guidance}
              onChange={(event) =>
                changeStep(index, { guidance: event.target.value })
              }
            />
            <button
              className="button compact danger"
              type="button"
              onClick={() =>
                setSteps((current) =>
                  current.filter((_, position) => position !== index),
                )
              }
              disabled={steps.length <= 2}
            >
              {t("Remove", "移除")}
            </button>
            <button
              className="button compact icon-only quiet"
              type="button"
              onClick={() =>
                setSteps((current) => {
                  const next = [...current];
                  [next[index - 1], next[index]] = [
                    next[index],
                    next[index - 1],
                  ];
                  return next;
                })
              }
              aria-label={t("Move up", "上移")}
              disabled={index === 0}
            >
              ↑
            </button>
          </div>
        ))}
        <div className="route-edit-actions">
          <button
            className="button"
            type="button"
            onClick={() =>
              setSteps((current) => [
                ...current,
                {
                  concept_id: 0,
                  guidance: "",
                },
              ])
            }
            disabled={steps.length >= 30 || !graph.nodes.length}
          >
            {t("Add step", "添加步骤")}
          </button>
          <button className="button primary" disabled={busy || steps.length < 2}>
            {t("Save route", "保存路线")}
          </button>
          {routeId !== null && (
            <button className="button danger" type="button" onClick={() => void remove()} disabled={busy}>
              {t("Delete route", "删除路线")}
            </button>
          )}
        </div>
      </form>
      {error && (
        <Feedback tone="error" className="error">
          {error}
        </Feedback>
      )}
    </section>
  );
}
