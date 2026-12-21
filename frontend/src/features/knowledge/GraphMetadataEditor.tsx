import {useMapText} from "../../shared/ui/MapLanguage";
import { useLanguage } from "../../shared/ui/Language";
import { useEffect, useState, type FormEvent } from "react";
import {
  api,
  type Course,
  type EvidenceRecord,
  type Graph,
} from "../../shared/api";

export function GraphMetadataEditor({
  course,
  graph,
  selectedId,
  onSaved,
}: {
  course: Course;
  graph: Graph;
  selectedId: number | null;
  onSaved: () => void;
}) {
  const { t } = useLanguage();
  const {label}=useMapText();

  const [groupId, setGroupId] = useState<number | null>(
    graph.groups[0]?.id ?? null,
  );
  const [groupTitle, setGroupTitle] = useState("");
  const [groupSubtitle, setGroupSubtitle] = useState("");
  const [groupPosition, setGroupPosition] = useState(0);
  const [relationId, setRelationId] = useState<number | null>(null);
  const [relationType, setRelationType] = useState("");
  const [relationLabel, setRelationLabel] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const [allEvidence, setAllEvidence] = useState<EvidenceRecord[]>([]);
  const [attached, setAttached] = useState<EvidenceRecord[]>([]);
  const [evidenceId, setEvidenceId] = useState("");
  const [evidenceOffset, setEvidenceOffset] = useState(0);
  const [evidenceTotal, setEvidenceTotal] = useState(0);
  const [evidenceRevision, setEvidenceRevision] = useState(0);
  const relations = graph.relations.filter(
    (edge) => edge.source_id === selectedId || edge.target_id === selectedId,
  );

  useEffect(() => {
    const group =
      graph.groups.find((item) => item.id === groupId) ?? graph.groups[0];
    setGroupId(group?.id ?? null);
    setGroupTitle(group?.title ?? "");
    setGroupSubtitle(group?.subtitle ?? "");
    setGroupPosition(group?.position ?? 0);
  }, [graph, groupId]);
  useEffect(() => {
    const relation =
      relations.find((item) => item.id === relationId) ?? relations[0];
    setRelationId(relation?.id ?? null);
    setRelationType(relation?.relation_type ?? "leads_to");
    setRelationLabel(relation?.label ?? "");
  }, [graph, selectedId, relationId]);
  useEffect(() => {
    if (relationId === null) return;
    let live = true;
    Promise.all([
      api.evidence(course.id, evidenceOffset),
      api.relationEvidence(course.id, relationId),
    ])
      .then(([page, linked]) => {
        if (live) {
          setAllEvidence(page.items);
          setEvidenceTotal(page.total);
          setAttached(linked.items);
        }
      })
      .catch((issue) => live && setError((issue as Error).message));
    return () => {
      live = false;
    };
  }, [relationId, course.id, evidenceOffset, evidenceRevision]);

  async function saveGroup(event: FormEvent) {
    event.preventDefault();
    if (groupId === null) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.updateGroup(course.id, groupId, {
        title: groupTitle.trim(),
        subtitle: groupSubtitle.trim() || null,
        position: groupPosition,
      });
      setNotice(t("Group changes saved.", "已保存分组。"));
      onSaved();
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function saveRelation(event: FormEvent) {
    event.preventDefault();
    if (relationId === null) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.updateRelation(course.id, relationId, {
        relation_type: relationType,
        label: relationLabel.trim(),
      });
      setNotice(t("Relation changes saved.", "已保存关系。"));
      onSaved();
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function attachEvidence() {
    if (relationId === null || !evidenceId) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.linkRelationEvidence(course.id, relationId, Number(evidenceId));
      setEvidenceId("");
      setEvidenceRevision((value) => value + 1);
      setNotice(t("Evidence linked to relation.", "已关联证据。"));
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function detachEvidence(id: number) {
    if (relationId === null) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.unlinkRelationEvidence(course.id, relationId, id);
      setEvidenceRevision((value) => value + 1);
      setNotice(t("Evidence link removed.", "已移除关联。"));
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="graph-editor-grid">
        <form onSubmit={(event) => void saveGroup(event)}>
          <h3>{t("Group details", "分组详情")}</h3>
          {graph.groups.length ? (
            <>
              <label>
                {t("Group", "分组")}
                <select
                  value={groupId ?? ""}
                  onChange={(event) => setGroupId(Number(event.target.value))}
                >
                  {graph.groups.map((group) => (
                    <option key={group.id} value={group.id}>
                      {label(group.title)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("Title", "标题")}
                <input
                  required
                  maxLength={240}
                  value={groupTitle}
                  onChange={(event) => setGroupTitle(event.target.value)}
                />
              </label>
              <label>
                {t("Subtitle", "副标题")}
                <input
                  maxLength={240}
                  value={groupSubtitle}
                  onChange={(event) => setGroupSubtitle(event.target.value)}
                />
              </label>
              <label>
                {t("Position", "位置")}
                <input
                  type="number"
                  min={0}
                  value={groupPosition}
                  onChange={(event) =>
                    setGroupPosition(Number(event.target.value))
                  }
                />
              </label>
              <button className="button primary" disabled={busy || !groupTitle.trim()}>
                {t("Save group", "保存分组")}
              </button>
            </>
          ) : (
            <p>{t("No groups yet. Add one above.", "请先添加分组。")}</p>
          )}
        </form>
        <form onSubmit={(event) => void saveRelation(event)}>
          <h3>{t("Selected concept relation", "当前概念的关联")}</h3>
          {relations.length ? (
            <>
              <label>
                {t("Relation", "关系")}
                <select
                  value={relationId ?? ""}
                  onChange={(event) =>
                    setRelationId(Number(event.target.value))
                  }
                >
                  {relations.map((edge) => (
                    <option key={edge.id} value={edge.id}>
                      {
                        graph.nodes.find((node) => node.id === edge.source_id)
                          ?.title
                      }{" "}
                      →{" "}
                      {
                        graph.nodes.find((node) => node.id === edge.target_id)
                          ?.title
                      }
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("Type", "类型")}
                <select
                  value={relationType}
                  onChange={(event) => setRelationType(event.target.value)}
                >
                  <option value="reference_relation">
                    {t("Reference relation", "参考关系")}
                  </option>
                  <option value="leads_to">{t("Leads to", "指向")}</option>
                  <option value="prerequisite">
                    {t("Prerequisite", "前提")}
                  </option>
                  <option value="supports">{t("Supports", "支持")}</option>
                  <option value="contrasts">{t("Contrasts", "对比")}</option>
                  <option value="applies_to">
                    {t("Applies to", "适用于")}
                  </option>
                </select>
              </label>
              <label>
                {t("Label", "说明")}
                <input
                  maxLength={160}
                  value={relationLabel}
                  onChange={(event) => setRelationLabel(event.target.value)}
                />
              </label>
              <button className="button primary" disabled={busy}>
                {t("Save relation", "保存关系")}
              </button>
            </>
          ) : (
            <p>{t("No relation selected.", "未选择关系")}</p>
          )}
        </form>
        <div className="graph-relation-evidence">
          <h3>{t("Relation evidence", "关系证据")}</h3>
          {relationId === null ? (
            <p>{t("Select a related concept first.", "请先选择相关概念。")}</p>
          ) : (
            <>
              <select
                aria-label={t("Evidence to attach", "待关联的证据")}
                value={evidenceId}
                onChange={(event) => setEvidenceId(event.target.value)}
              >
                <option value="">{t("Choose evidence", "选择证据")}</option>
                {allEvidence
                  .filter(
                    (item) => !attached.some((link) => link.id === item.id),
                  )
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.claim_kind} · {item.claim_text.slice(0, 90)}
                    </option>
                  ))}
              </select>
              <button
                className="button compact"
                onClick={() => void attachEvidence()}
                disabled={busy || !evidenceId}
              >
                {t("Attach evidence", "关联证据")}
              </button>
              {evidenceTotal > 100 && (
                <div className="lens-pagination">
                  <button
                    className="button compact"
                    disabled={!evidenceOffset}
                    onClick={() =>
                      setEvidenceOffset(Math.max(0, evidenceOffset - 100))
                    }
                  >
                    {t("Previous", "上一页")}
                  </button>
                  <span>
                    {evidenceOffset + 1}–
                    {Math.min(evidenceOffset + 100, evidenceTotal)} of{" "}
                    {evidenceTotal}
                  </span>
                  <button
                    className="button compact"
                    disabled={evidenceOffset + 100 >= evidenceTotal}
                    onClick={() => setEvidenceOffset(evidenceOffset + 100)}
                  >
                    {t("Next", "下一页")}
                  </button>
                </div>
              )}
              {attached.map((item) => (
                <div className="graph-edit-relation" key={item.id}>
                  <span>
                    {item.claim_kind} · {item.claim_text.slice(0, 90)}
                    <small>
                      {item.verification} · {item.material_title}
                    </small>
                  </span>
                  <button
                    className="button compact danger"
                    onClick={() => void detachEvidence(item.id)}
                    disabled={busy}
                  >
                    {t("Remove", "移除")}
                  </button>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="notice" role="status">
          {notice}
        </div>
      )}
    </>
  );
}
