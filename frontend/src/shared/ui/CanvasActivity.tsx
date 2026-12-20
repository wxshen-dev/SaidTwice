import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocation } from "react-router";
import { api, type CanvasActivity } from "../api";

const Context = createContext<{
  activity?: CanvasActivity;
  refresh: () => Promise<CanvasActivity | undefined>;
  offline: boolean;
}>({ refresh: async () => undefined, offline: false });

export function CanvasActivityProvider({ children }: { children: ReactNode }) {
  const [activity, setActivity] = useState<CanvasActivity>();
  const [offline, setOffline] = useState(false);
  const current = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    current.current?.abort();
    const ctl = (current.current = new AbortController());
    try {
      const next = await api.activity(ctl.signal);
      if (ctl.signal.aborted) return;
      setOffline(false);
      setActivity(next);
      return next;
    } catch {
      if (!ctl.signal.aborted) setOffline(true);
    }
  }, []);
  useEffect(() => {
    refresh();
    return () => current.current?.abort();
  }, [refresh]);
  useEffect(() => {
    const timer = window.setInterval(
      () => {
        if (!document.hidden) void refresh();
      },
      activity?.state === "enabled" ? 15000 : 60000,
    );
    return () => window.clearInterval(timer);
  }, [activity?.state, refresh]);
  return (
    <Context.Provider value={{ activity, refresh, offline }}>
      {children}
    </Context.Provider>
  );
}

export const useCanvasActivity = () => useContext(Context);

// The first snapshot describes the data already being loaded by the page.
export function useCanvasRevision(id?: number) {
  const { activity } = useCanvasActivity();
  const stamp = id ? activity?.courses[id] : activity?.revision;
  const initial = useRef<string | null | undefined>(undefined);
  if (activity && initial.current === undefined)
    initial.current = stamp ?? null;
  return stamp && stamp !== initial.current ? stamp : "";
}

export function useCanvasWake(course?: number) {
  const { pathname } = useLocation();
  const { activity, refresh } = useCanvasActivity();
  const priority = ["/live", "/materials", "/assignments"].includes(pathname)
    ? course
    : undefined;
  useEffect(() => {
    const wake = () => {
      if (!document.hidden && activity?.state === "enabled")
        void api.wakeCanvas(priority).catch(refresh);
    };
    const resume = () => {
      if (document.hidden) return;
      void refresh();
      wake();
    };
    wake();
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [priority, activity?.state, refresh]);
}
