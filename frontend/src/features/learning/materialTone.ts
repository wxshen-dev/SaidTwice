// The displayed status still comes from the file or Canvas record.
export function materialTone(state: string | null | undefined) {
  switch (state) {
    case "submitted":
    case "graded":
    case "ready":
    case "saved":
      return "success";
    case "failed":
    case "missing":
      return "error";
    case "needs_ocr":
    case "needs_access":
    case "unsubmitted":
    case "check":
      return "attention";
    default:
      return "neutral";
  }
}
