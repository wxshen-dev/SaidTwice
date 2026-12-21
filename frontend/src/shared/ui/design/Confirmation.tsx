import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import { useLanguage } from "../Language";
import { useLayerClose } from "../dismiss";
import { PaperLayer } from "./PaperLayer";

type Question = {
  title: string;
  message: string;
  action: string;
  destructive?: boolean;
};
type Request = Question & { finish: (accepted: boolean) => void };
const Context = createContext<((request: Request | null) => void) | null>(null);

export function ConfirmationProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<Request | null>(null);
  const { t } = useLanguage();
  const layer = useLayerClose(() => request?.finish(false));
  return (
    <Context.Provider value={setRequest}>
      {children}
      {request && (
        <PaperLayer
          key={request.title}
          ref={layer.ref}
          kind="confirm"
          className="confirm-dialog"
          aria-labelledby="confirmation-title"
          aria-describedby="confirmation-text"
          onDismiss={layer.close}
        >
          <header>
            <h2 id="confirmation-title">{request.title}</h2>
            <button
              type="button"
              className="button quiet compact icon-only"
              onClick={layer.close}
              aria-label={t("Close", "关闭")}
            >
              <X aria-hidden />
            </button>
          </header>
          <p id="confirmation-text" tabIndex={0}>
            {request.message}
          </p>
          <footer>
            <button
              type="button"
              data-initial-focus
              className="button"
              onClick={layer.close}
            >
              {t("Cancel", "取消")}
            </button>
            <button
              type="button"
              className={
                request.destructive ? "button danger" : "button primary"
              }
              onClick={() => layer.finish(() => request.finish(true))}
            >
              {request.action}
            </button>
          </footer>
        </PaperLayer>
      )}
    </Context.Provider>
  );
}

// A request belongs to its caller. Navigating away can never authorize it.
export function useConfirmation() {
  const show = useContext(Context);
  if (!show) throw new Error("ConfirmationProvider missing");
  const pending = useRef<Request | null>(null);
  useLayoutEffect(() => () => pending.current?.finish(false), []);
  return (question: Question) =>
    new Promise<boolean>((resolve) => {
      pending.current?.finish(false);
      const request: Request = {
        ...question,
        finish(approved) {
          if (pending.current !== request) return;
          pending.current = null;
          show(null);
          resolve(approved);
        },
      };
      pending.current = request;
      show(request);
    });
}
