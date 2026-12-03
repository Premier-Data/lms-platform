// Convert between the path editor's single ordered list and the stored shape
// (learning_path_courses positions plus path_accuracy_steps placement). Pure.
import { isUuid } from "./structure";
import { buildListItems, type ListStepInput } from "./list-items";

export type PathEntry =
  | { type: "course"; course_id: string }
  | { type: "accuracy"; item_id: string };

export const MAX_PATH_ENTRIES = 200;

export type SplitResult =
  | {
      ok: true;
      courseIds: string[];
      steps: { item_id: string; after_course_position: number; seq: number }[];
    }
  | { ok: false; error: string };

export function splitEntries(entries: unknown): SplitResult {
  if (!Array.isArray(entries)) return { ok: false, error: "entries must be an array" };
  if (entries.length > MAX_PATH_ENTRIES) return { ok: false, error: "Too many entries" };
  const courseIds: string[] = [];
  const steps: { item_id: string; after_course_position: number; seq: number }[] = [];
  const seenCourses = new Set<string>();
  const seenItems = new Set<string>();
  let seq = 0;
  for (const e of entries) {
    const entry = e as Record<string, unknown> | null;
    if (entry && entry.type === "course" && isUuid(entry.course_id)) {
      if (seenCourses.has(entry.course_id)) return { ok: false, error: "Duplicate course in path" };
      seenCourses.add(entry.course_id);
      courseIds.push(entry.course_id);
      seq = 0;
    } else if (entry && entry.type === "accuracy" && isUuid(entry.item_id)) {
      if (seenItems.has(entry.item_id)) {
        return { ok: false, error: "An accuracy item can only be in a path once" };
      }
      seenItems.add(entry.item_id);
      steps.push({ item_id: entry.item_id, after_course_position: courseIds.length - 1, seq });
      seq += 1;
    } else {
      return { ok: false, error: "Invalid entry" };
    }
  }
  return { ok: true, courseIds, steps };
}

/** Inverse of splitEntries, ordered like the learner and list views. */
export function toEntries(
  courses: readonly { course_id: string; position: number }[],
  steps: readonly (ListStepInput & { item_id: string })[]
): PathEntry[] {
  return buildListItems(
    courses.map((c) => ({ course_id: c.course_id, position: c.position, course: null })),
    steps
  ).map((it) =>
    it.type === "course"
      ? { type: "course", course_id: it.key.slice("course:".length) }
      : { type: "accuracy", item_id: it.step.item_id }
  );
}
