import { Feedback } from "../../shared/ui/design/Information";
import { useLanguage } from "../../shared/ui/Language";
import { useState } from "react";
import { Download, FileText } from "lucide-react";
import { api, type CanvasFile } from "../../shared/api";
import { OpenLocalOriginal } from "./LocalOriginal";

type Props = {
  file: CanvasFile;
  courseId: number;
  materialId: number;
  onSaved: (result: CanvasFile) => void;
};

export function CanvasFileCard({ file, courseId, materialId, onSaved }: Props) {
  const { t } = useLanguage();

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    setBusy(true);
    setError("");
    try {
      onSaved(await api.saveCanvasPDF(courseId, materialId, file.file_id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="attachment-row">
      <FileText className="icon-title" aria-hidden />
      <div>
        <strong>{file.name}</strong>
        <small>
          {file.extension.toUpperCase()}{" "}
          {file.material_id
            ? t("· Saved on this device", "· 已保存在本机")
            : t("· Canvas link", "· Canvas 链接")}
        </small>
      </div>
      {file.material_id ? (
        <OpenLocalOriginal
          extension={file.extension}
          courseId={courseId}
          materialId={file.material_id}
        />
      ) : file.extension !== "pdf" ? (
        <small>{t("Sync to restore", "同步以恢复")}</small>
      ) : (
        <button className="button" disabled={busy} onClick={save}>
          <Download className="icon-inline" />
          {busy ? t("Saving…", "保存中…") : t("Save PDF", "保存 PDF")}
        </button>
      )}
      {error && !file.material_id && (
        <Feedback as="p" tone="error">
          {error}
        </Feedback>
      )}
    </div>
  );
}
