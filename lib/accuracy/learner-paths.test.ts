import { describe, expect, it } from "vitest";
import {
  evaluateLearnerPath,
  isCourseLocked,
  nextCourseIds,
  stepCounts,
  type LearnerPathInput,
} from "./learner-paths";
import { buildPathItems } from "./path-items";

const step = (id: string, after: number, seq = 0) => ({
  id,
  after_course_position: after,
  seq,
  pass_mark: null,
});
const graded = (stepId: string) => ({
  id: `r-${stepId}`,
  step_id: stepId,
  created_at: "2026-01-01T00:00:00Z",
  accuracy: 0.9,
});

function path(
  statuses: Record<string, string | null>,
  steps: LearnerPathInput["steps"],
  extra: Partial<LearnerPathInput> = {}
) {
  return evaluateLearnerPath({
    courses: ["A", "B"].map((c, i) => ({ course_id: c, position: i, status: statuses[c] })),
    steps,
    results: [],
    progress: [],
    ...extra,
  });
}
const lockedOf = (p: ReturnType<typeof path>) =>
  p.items.map((i) => `${i.type === "course" ? i.course_id : i.step_id}:${i.locked}:${i.complete}`);

describe("evaluateLearnerPath", () => {
  it("step before the first course: course A locked until the step is graded", () => {
    const steps = [step("S", -1)];
    const open = path({}, steps);
    expect(lockedOf(open)).toEqual(["S:false:false", "A:true:false", "B:true:false"]);
    expect(isCourseLocked([open], "A")).toBe(true);

    const done = path({}, steps, { results: [graded("S")] });
    expect(lockedOf(done)).toEqual(["S:false:true", "A:false:false", "B:true:false"]);
    expect(isCourseLocked([done], "A")).toBe(false);
  });

  it("step between two courses: B locked until graded or signed off", () => {
    const steps = [step("S", 0)];
    const statuses = { A: "completed" };
    const waiting = path(statuses, steps);
    expect(lockedOf(waiting)).toEqual(["A:false:true", "S:false:false", "B:true:false"]);
    expect(isCourseLocked([waiting], "B")).toBe(true);

    const graded1 = path(statuses, steps, { results: [graded("S")] });
    expect(isCourseLocked([graded1], "B")).toBe(false);

    const signed = path(statuses, steps, {
      progress: [{ step_id: "S", signed_off_at: "2026-02-01T00:00:00Z", cleared_at: null }],
    });
    expect(isCourseLocked([signed], "B")).toBe(false);

    const cleared = path(statuses, steps, {
      progress: [
        {
          step_id: "S",
          signed_off_at: "2026-02-01T00:00:00Z",
          cleared_at: "2026-03-01T00:00:00Z",
        },
      ],
    });
    expect(isCourseLocked([cleared], "B")).toBe(true);
  });

  it("step at the end: no course is affected", () => {
    const p = path({ A: "completed" }, [step("S", 1)]);
    expect(lockedOf(p)).toEqual(["A:false:true", "B:false:false", "S:true:false"]);
    expect(isCourseLocked([p], "B")).toBe(false);
  });

  it("returns the same items as buildPathItems (My Courses rule)", () => {
    const steps = [step("S1", -1), step("S2", 0, 1), step("S3", 1)];
    const results = [graded("S2")];
    const p = path({ A: "completed" }, steps, { results });
    const expected = buildPathItems(
      [
        { course_id: "A", position: 0, status: "completed" },
        { course_id: "B", position: 1, status: undefined },
      ],
      [
        { id: "S1", after_course_position: -1, seq: 0, complete: false },
        { id: "S2", after_course_position: 0, seq: 1, complete: true },
        { id: "S3", after_course_position: 1, seq: 0, complete: false },
      ]
    );
    expect(p.items).toEqual(expected);
  });

  it("path without steps behaves like the course-only rule", () => {
    const p = path({ A: "completed" }, []);
    expect(isCourseLocked([p], "A")).toBe(false);
    expect(isCourseLocked([p], "B")).toBe(false);
    const q = path({}, []);
    expect(isCourseLocked([q], "B")).toBe(true);
    expect([...nextCourseIds([q])]).toEqual(["A"]);
    expect(stepCounts([q])).toEqual({ done: 0, total: 0 });
  });
});

describe("course access across paths", () => {
  it("a course outside every path is never locked", () => {
    expect(isCourseLocked([path({}, [step("S", -1)])], "Z")).toBe(false);
    expect(isCourseLocked([], "A")).toBe(false);
  });

  it("a course in several paths is locked only when locked in all of them", () => {
    const lockedPath = path({}, [step("S", -1)]); // A locked
    const openPath = path({}, []); // A first, open
    expect(isCourseLocked([lockedPath, openPath], "A")).toBe(false);
    expect(isCourseLocked([lockedPath, lockedPath], "A")).toBe(true);
  });
});

describe("dashboard helpers", () => {
  it("nextCourseIds: an unfinished step blocks the courses after it", () => {
    const blocked = path({ A: "completed" }, [step("S", 0)]);
    expect(nextCourseIds([blocked]).size).toBe(0);
    const after = path({ A: "completed" }, [step("S", 0)], { results: [graded("S")] });
    expect([...nextCourseIds([after])]).toEqual(["B"]);
  });

  it("stepCounts sums done and total over paths with steps", () => {
    const p1 = path({}, [step("S1", -1), step("S2", 1)], { results: [graded("S1")] });
    const p2 = path({}, []);
    expect(stepCounts([p1, p2])).toEqual({ done: 1, total: 2 });
    expect(p1.courseTotal + p1.stepTotal).toBe(4);
    expect(p1.courseDone + p1.stepDone).toBe(1);
  });
});
