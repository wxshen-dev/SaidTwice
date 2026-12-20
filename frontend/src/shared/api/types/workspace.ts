export type DisplayLanguage = "en" | "bilingual" | "zh";

export type Course = {
  id: number;
  code: string | null;
  name: string;
  instructor: string | null;
  term: string | null;
  created_at: string;
};

export type CoursePage = {
  items: Course[];
  total: number;
  limit: number;
  offset: number;
};

export type CourseSource = {
  kind:
    "record" | "syllabus" | "course_material" | "code" | "name" | "conflict";
  material_id: number | null;
  passage_id: number | null;
  locator_kind: string | null;
  locator_index: number | null;
};

export type CourseFolder = Course & {
  instructor_source: CourseSource | null;
  term_source: CourseSource | null;
  linked: boolean;
  sync: {
    status: string;
    time: string;
    attention: number;
    lists: string[];
    failed: boolean;
  } | null;
  slots: (Pick<
    import("../live").ClassSlot,
    "start" | "end" | "source" | "source_id"
  > & {
    previous_start: string | null;
  })[];
  weekly: { day: string; start: string; end: string; source: CourseSource }[];
};

export type ProviderResult = {
  provider: string;
  executable_found: boolean;
  inference_verified: boolean;
  detail: string;
};

export type InferenceStatus = {
  study_cli_enabled: boolean;
  cloud_llm_enabled: boolean;
  codex_cli_found: boolean;
  claude_cli_found: boolean;
  inference_verified: boolean;
};

export type AgendaCourse = Pick<Course, "id" | "code" | "name" | "term">;

export type Deadline = {
  id: number;
  course_id: number;
  title: string;
  due_at: string;
  origin: "manual" | "canvas_assignment" | "canvas_quiz";
  kind: "assignment" | "exam";
  activity_kind: string | null;
};

export type AgendaPage = {
  courses: AgendaCourse[];
  slots: (import("../live").ClassSlot & {
    previous_start: string | null;
    online: boolean;
  })[];
  days_off: {
    course_id: number;
    day: string;
    source_id: number;
    source: "syllabus" | "course_material" | "announcement";
  }[];
  deadlines: Deadline[];
  next_after: number | null;
  truncated: boolean;
};
