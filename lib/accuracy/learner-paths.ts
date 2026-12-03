// One shared rule for a learner's learning paths with accuracy steps.
// My Courses, the course detail page and the dashboard all use this, so a
// course is locked in exactly the same cases everywhere.
import { buildPathItems, type PathItem } from "./path-items";
import { evaluateStep, type StepEvaluation } from "./evaluate-step";

export type LearnerPathInput = {
  courses: { course_id: string; position: number; status?: string | null }[];
  steps: {
    id: string;
    after_course_position: number;
    seq: number;
    pass_mark: number | null;
  }[];
  results: { id: string; step_id: string; created_at: string; accuracy: number }[];
  progress: {
    step_id: string;
    signed_off_at: string | null;
    cleared_at: string | null;
  }[];
};

export type LearnerPath = {
  items: PathItem[];
  /** Evaluation per step id (this learner only). */
  evaluations: Map<string, StepEvaluation>;
  courseTotal: number;
  courseDone: number;
  stepTotal: number;
  stepDone: number;
};

/** Items and progress of one path for one learner. Lock rule: buildPathItems. */
export function evaluateLearnerPath(input: LearnerPathInput): LearnerPath {
  const evaluations = new Map<string, StepEvaluation>();
  for (const s of input.steps) {
    evaluations.set(
      s.id,
      evaluateStep(
        input.results
          .filter((r) => r.step_id === s.id)
          .map((r) => ({ id: r.id, created_at: r.created_at, accuracy: r.accuracy })),
        input.progress.find((p) => p.step_id === s.id) ?? null,
        s.pass_mark
      )
    );
  }
  const items = buildPathItems(
    input.courses,
    input.steps.map((s) => ({
      id: s.id,
      after_course_position: s.after_course_position,
      seq: s.seq,
      complete: evaluations.get(s.id)!.complete,
    }))
  );
  return {
    items,
    evaluations,
    courseTotal: input.courses.length,
    courseDone: input.courses.filter((c) => c.status === "completed").length,
    stepTotal: input.steps.length,
    stepDone: [...evaluations.values()].filter((e) => e.complete).length,
  };
}

/**
 * Is the course locked for this learner? A course that is in none of the
 * learner's assigned paths is never locked. A course in several paths is
 * locked only when it is locked in every one of them (the same as it showing
 * as open in at least one path on My Courses).
 */
export function isCourseLocked(paths: readonly LearnerPath[], courseId: string): boolean {
  const states: boolean[] = [];
  for (const p of paths) {
    for (const item of p.items) {
      if (item.type === "course" && item.course_id === courseId) states.push(item.locked);
    }
  }
  return states.length > 0 && states.every(Boolean);
}

/**
 * Courses that are the learner's "next up" in a path: the first incomplete
 * item of the path, when that item is a course. For paths without accuracy
 * steps this is the first course that is not completed, as before.
 */
export function nextCourseIds(paths: readonly LearnerPath[]): Set<string> {
  const out = new Set<string>();
  for (const p of paths) {
    const next = p.items.find((i) => !i.complete);
    if (next && next.type === "course") out.add(next.course_id);
  }
  return out;
}

/** Done and total counts for the dashboard: steps only from paths that have them. */
export function stepCounts(paths: readonly LearnerPath[]): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const p of paths) {
    done += p.stepDone;
    total += p.stepTotal;
  }
  return { done, total };
}
