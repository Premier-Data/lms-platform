// Combined, numbered sequence of a path's courses and accuracy steps for the
// admin Learning Paths list. Ordering comes from buildPathItems so it matches
// what the learner sees.
import { buildPathItems } from "./path-items";

export type ListStepKind = "specific_stats" | "golden_accuracy" | "practice";

export type ListCourseInput<C> = { course_id: string; position: number; course: C };
export type ListStepInput = {
  id: string;
  item_id?: string;
  kind: ListStepKind;
  title: string;
  after_course_position: number;
  seq: number;
  round_name?: string | null;
  category_name?: string | null;
  has_master?: boolean;
};

export type ListItem<C, S extends ListStepInput = ListStepInput> =
  | { type: "course"; n: number; key: string; course: C }
  | { type: "step"; n: number; key: string; step: S };

export function buildListItems<C, S extends ListStepInput>(
  courses: readonly ListCourseInput<C>[],
  steps: readonly S[]
): ListItem<C, S>[] {
  const courseById = new Map(courses.map((c) => [c.course_id, c.course]));
  const stepById = new Map(steps.map((s) => [s.id, s]));
  const items = buildPathItems(
    courses.map((c) => ({ course_id: c.course_id, position: c.position })),
    steps.map((s) => ({
      id: s.id,
      after_course_position: s.after_course_position,
      seq: s.seq,
      complete: false,
    }))
  );
  return items.map((it, i) =>
    it.type === "course"
      ? { type: "course", n: i + 1, key: it.key, course: courseById.get(it.course_id) as C }
      : { type: "step", n: i + 1, key: it.key, step: stepById.get(it.step_id) as S }
  );
}

/** Step counts per kind, in a fixed kind order, zero kinds omitted. */
export function summarizeSteps(
  steps: readonly { kind: ListStepKind }[]
): { total: number; byKind: { kind: ListStepKind; count: number }[] } {
  const kinds: ListStepKind[] = ["specific_stats", "golden_accuracy", "practice"];
  return {
    total: steps.length,
    byKind: kinds
      .map((kind) => ({ kind, count: steps.filter((s) => s.kind === kind).length }))
      .filter((k) => k.count > 0),
  };
}
