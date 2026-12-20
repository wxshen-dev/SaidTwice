export type CanvasStatus = {
  configured: boolean;
  base_url: string | null;
  real_connection_verified: boolean;
};

export type CanvasCourse = {
  id: number;
  name: string;
  course_code: string | null;
};

export type CanvasPreview = {
  external_course_id: number;
  modules: {
    id: number;
    name: string;
    position: number;
    items: { id: number; title: string; type: string; html_url?: string }[];
  }[];
};

export type CanvasSync = {
  changed: number;
  elapsed_seconds: number;
  sync_failed: boolean;
  run_id: number;
  status: string;
  resource_count: number;
  ready_count: number;
  attention_count: number;
  errors: string[];
  scope: string;
};

export type SyncProgress = {
  stage: "catalog" | "pages" | "links" | "files" | "downloads" | "saving";
  done: number;
  total: number;
};

export type CanvasSummary = {
  progress: SyncProgress | null;
  linked: boolean;
  external_course_id: number | null;
  last_sync: {
    run_id: number;
    error: string | null;
    sync_failed: boolean;
    status: string;
    created_at: string;
    resource_count: number;
    attention_count: number;
  } | null;
};

export type AutoPolicy = "term" | "always" | "off";
export type CanvasActivity = {
  state: "off" | "enabled" | "paused";
  checked: string | null;
  unread: number;
  failed: number;
  revision: string | null;
  courses: Record<number, string>;
};
export type AutoPreferences = {
  state: CanvasActivity["state"];
  items: {
    id: number;
    name: string;
    code: string | null;
    policy: AutoPolicy;
    records: boolean;
    record_status: { checked: string; count: number; limited: number } | null;
    period: "current" | "recent" | "upcoming" | "past" | "future" | "unknown";
    checked: string | null;
    retry_at: string | null;
  }[];
};
export type CanvasChange = {
  id: number;
  course_id: number;
  material_id: number | null;
  title: string;
  resource_type: string;
  created_at: string;
  changes: string[];
  old_due: string | null;
  new_due: string | null;
};
