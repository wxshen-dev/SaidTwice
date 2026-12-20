import { request } from "./client";
import type {
  CanvasStatus,
  AutoPreferences,
  AutoPolicy,
  CanvasActivity,
  CanvasChange,
  CanvasCourse,
  CanvasPreview,
  CanvasSync,
  SyncProgress,
  CanvasSummary,
  CanvasFile,
} from "./types";

export const canvasApi = {
  activity: (signal?: AbortSignal) =>
    request<CanvasActivity>("/canvas/activity", { signal }),
  autoPreferences: () => request<AutoPreferences>("/canvas/auto-sync"),
  autoConfigure: (
    enabled: boolean,
    policies: Record<number, AutoPolicy>,
    records?: Record<number, boolean>,
  ) =>
    request<AutoPreferences>("/canvas/auto-sync", {
      method: "PUT",
      body: JSON.stringify({ enabled, policies, records }),
    }),
  wakeCanvas: (id?: number) =>
    request<void>("/canvas/auto-sync/wake" + (id ? "?course_id=" + id : ""), {
      method: "POST",
    }),
  updates: (course?: number, before?: number) => {
    const params = new URLSearchParams();
    if (course) params.set("course_id", String(course));
    if (before) params.set("before", String(before));
    return request<{ items: CanvasChange[]; more: boolean }>(
      "/canvas/updates?" + params,
    );
  },
  readUpdates: (ids: number[], course_id?: number) =>
    request<void>("/canvas/updates/read", {
      method: "POST",
      body: JSON.stringify({ ids, course_id }),
    }),
  inlineImageUrl: (courseId: number, fileId: number) =>
    `/api/canvas/courses/${courseId}/images/${fileId}`,
  saveCanvasPDF: (courseId: number, materialId: number, fileId: number) =>
    request<CanvasFile>(
      `/canvas/courses/${courseId}/materials/${materialId}/pdfs/${fileId}`,
      { method: "POST" },
    ),
  canvasStatus: () => request<CanvasStatus>("/canvas/status"),
  canvasTest: () =>
    request<{
      connected: boolean;
      accessible_course_count: number;
      scope: string;
      items: CanvasCourse[];
    }>("/canvas/test", { method: "POST" }),
  canvasCourses: () => request<{ items: CanvasCourse[] }>("/canvas/courses"),
  canvasPreview: (externalId: number) =>
    request<CanvasPreview>(`/canvas/courses/${externalId}/preview`),
  canvasImport: (externalId: number) =>
    request<{ course_id: number; created: boolean }>(
      `/canvas/courses/${externalId}/import`,
      { method: "POST" },
    ),
  refreshSubmissions: (courseId: number) =>
    request<{ checked: number }>(
      "/canvas/courses/" + courseId + "/submissions/refresh",
      { method: "POST" },
    ),
  canvasSync: (courseId: number, full = false) =>
    request<CanvasSync>(
      `/canvas/courses/${courseId}/sync${full ? "?full=true" : ""}`,
      { method: "POST" },
    ),
  syncProgress: (courseId: number, signal: AbortSignal) =>
    request<SyncProgress | null>(`/canvas/courses/${courseId}/sync-progress`, {
      signal,
    }),
  canvasRetry: (courseId: number, runId: number) =>
    request<CanvasSync>(`/canvas/courses/${courseId}/sync/${runId}/retry`, {
      method: "POST",
    }),
  canvasSummary: (courseId: number) =>
    request<CanvasSummary>(`/canvas/courses/${courseId}/summary`),
};
