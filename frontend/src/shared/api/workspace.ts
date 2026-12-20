import { request } from "./client";
import type {
  DisplayLanguage,
  Course,
  CoursePage,
  CourseFolder,
  ProviderResult,
  InferenceStatus,
  AgendaPage,
} from "./types";

export const workspaceApi = {
  settings: () => request<{ display_language: DisplayLanguage }>("/settings"),
  setLanguage: (display_language: DisplayLanguage) =>
    request<{ display_language: DisplayLanguage }>("/settings", {
      method: "PATCH",
      body: JSON.stringify({ display_language }),
    }),
  courses: (signal?: AbortSignal) =>
    request<CoursePage>("/courses?limit=100&offset=0", { signal }),
  async courseDirectory(signal: AbortSignal) {
    const items: CourseFolder[] = [];
    let after: number | null = 0;
    do {
      const page: { items: CourseFolder[]; next_after: number | null } =
        await request(`/course-directory?after=${after}`, { signal });
      items.push(...page.items);
      after = page.next_after;
    } while (after !== null);
    return items;
  },
  correctCourse: (
    id: number,
    changes: Partial<Pick<Course, "instructor" | "term">>,
  ) =>
    request<Course>(`/courses/${id}`, {
      method: "PATCH",
      body: JSON.stringify(changes),
    }),
  course: (id: number) => request<Course>(`/courses/${id}`),
  createCourse: (value: Omit<Course, "id" | "created_at">) =>
    request<Course>("/courses", {
      method: "POST",
      body: JSON.stringify(value),
    }),
  checkProvider: (provider: string) =>
    request<ProviderResult>("/settings/providers/test", {
      method: "POST",
      body: JSON.stringify({ provider }),
    }),
  inferenceStatus: () => request<InferenceStatus>("/settings/inference"),
  async agenda(signal: AbortSignal) {
    const page = await request<AgendaPage>("/agenda", { signal });
    while (page.next_after !== null) {
      const next = await request<AgendaPage>(
        `/agenda?after=${page.next_after}`,
        { signal },
      );
      page.courses.push(...next.courses);
      page.slots.push(...next.slots);
      page.days_off.push(...next.days_off);
      page.deadlines.push(...next.deadlines);
      page.truncated ||= next.truncated;
      page.next_after = next.next_after;
    }
    return page;
  },
};
