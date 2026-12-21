import { ProgressMeter } from "./design/Reading";
import { Feedback } from "./design/Information";
import { useEffect, useState } from "react";
import { api, type SyncProgress } from "../api";
import { useLanguage } from "./Language";

export function CanvasProgress({
  id,
  initial,
  onIdle,
}: {
  id: number;
  initial?: SyncProgress | null;
  onIdle?: () => void;
}) {
  const { t } = useLanguage();
  const [state, setState] = useState(initial);
  const labels = {
    catalog: t("Checking lists", "检查目录"),
    pages: t("Checking pages", "核对页面"),
    links: t("Checking links", "检查链接"),
    files: t("Checking files", "核对附件"),
    downloads: t("Verifying content", "校验内容"),
    saving: t("Saving", "正在保存"),
  };
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function poll() {
      const next = await api
        .syncProgress(id, controller.signal)
        .catch(() => null);
      if (controller.signal.aborted) return;
      // The initiating page waits for its POST. A returning page checks the saved result.
      if (!next && onIdle) return onIdle();
      setState(next);
      timer = window.setTimeout(poll, 900);
    }
    timer = window.setTimeout(poll, 350);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [id, onIdle]);
  return (
    <Feedback as="span">
      {state ? labels[state.stage] : t("Syncing…", "同步中…")}
      {state?.total ? (
        <>
          {" "}
          {state.done}/{state.total}{" "}
          <ProgressMeter
            compact
            value={state.done}
            total={state.total}
            label={labels[state.stage]}
          />
        </>
      ) : null}
    </Feedback>
  );
}
