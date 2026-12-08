import { describe, expect, it } from "vitest";
import { buildPathReport, type PathReportInput } from "./learning-path-report";

const path: PathReportInput["path"] = {
  id: "p1",
  title: "Path",
  courses: [
    { course_id: "A", title: "Course A", position: 0, lessonIds: ["a1", "aq"], quizzes: [{ lesson_id: "aq", title: "A quiz" }] },
    { course_id: "B", title: "Course B", position: 1, lessonIds: ["b1", "b2", "b3"], quizzes: [] },
  ],
  steps: [
    { id: "S1", title: "Step 1", kind: "golden_accuracy", after_course_position: 0, seq: 0, pass_mark: null },
    { id: "S2", title: "Step 2", kind: "practice", after_course_position: 1, seq: 0, pass_mark: null },
  ],
};
const T = "2026-05-01T00:00:00Z";
const T2 = "2026-05-02T00:00:00Z";
const L = (id: string, name: string) => ({ id, name, email: `${id}@x.test` });

function build(over: Partial<PathReportInput>) {
  return buildPathReport({ path, learners: [], assignments: [], quizAttempts: [], results: [], stepProgress: [], ...over });
}
const done = (u: string, c: string) => ({ course_id: c, user_id: u, status: "completed", completed_at: T2, progress: { completed_lessons: [] } });

describe("buildPathReport", () => {
  it("orders columns: course, its quizzes, steps after it", () => {
    expect(build({}).columns.map((c) => c.key)).toEqual(["course:A", "quiz:aq", "step:S1", "course:B", "step:S2"]);
  });

  it("completed learner: 100%, best scores", () => {
    const r = build({
      learners: [L("u1", "Ann")],
      assignments: [done("u1", "A"), done("u1", "B")],
      quizAttempts: [
        { lesson_id: "aq", user_id: "u1", percentage: 50, passed: false },
        { lesson_id: "aq", user_id: "u1", percentage: 90, passed: true },
      ],
      results: [
        { id: "r1", step_id: "S1", user_id: "u1", created_at: T, accuracy: 0.6 },
        { id: "r2", step_id: "S1", user_id: "u1", created_at: T2, accuracy: 0.9 },
        { id: "r3", step_id: "S2", user_id: "u1", created_at: T, accuracy: 0.8 },
      ],
    });
    const l = r.learners[0];
    expect(l.completionPct).toBe(100);
    expect(l.quizAvg).toBe(90);
    expect(l.quizzesPassed).toBe(1);
    expect(l.cells["quiz:aq"]).toMatchObject({ status: "passed", bestPct: 90 });
    expect(l.cells["step:S1"]).toMatchObject({ status: "scored", bestPct: 90 });
    expect(l.accuracyAvg).toBe(85);
    expect(r.summary.completedCount).toBe(1);
  });

  it("partly complete learner", () => {
    const r = build({
      learners: [L("u2", "Bob")],
      assignments: [
        done("u2", "A"),
        { course_id: "B", user_id: "u2", status: "in_progress", completed_at: null, progress: { completed_lessons: ["b1", "zzz"], time_spent: { b1: 30 } } },
      ],
      results: [{ id: "r1", step_id: "S1", user_id: "u2", created_at: T, accuracy: 0.7 }],
    });
    const l = r.learners[0];
    expect(l.completionPct).toBe(50);
    expect(l.cells["course:B"]).toMatchObject({ status: "in_progress", lessonsDone: 1, lessonsTotal: 3 });
    expect(l.cells["step:S2"]).toMatchObject({ status: "not_started", bestPct: null });
    expect(l.accuracyAvg).toBe(70);
    expect(l.seconds).toBe(30);
  });

  it("a deleted check does not count", () => {
    const r = build({
      learners: [L("u3", "Cy")],
      results: [
        { id: "r1", step_id: "S2", user_id: "u3", created_at: T, accuracy: 0.9, deleted_at: T2 },
        { id: "r2", step_id: "S1", user_id: "u3", created_at: T, accuracy: 0.95, deleted_at: T2 },
        { id: "r3", step_id: "S1", user_id: "u3", created_at: T2, accuracy: 0.7 },
      ],
    });
    const l = r.learners[0];
    expect(l.cells["step:S2"]).toMatchObject({ status: "not_started", bestPct: null });
    expect(l.cells["step:S1"]).toMatchObject({ bestPct: 70 });
    expect(l.accuracyAvg).toBe(70);
    expect(l.itemsDone).toBe(1);
  });

  it("best of live results when none deleted", () => {
    const r = build({
      learners: [L("u3", "Cy")],
      results: [
        { id: "r1", step_id: "S1", user_id: "u3", created_at: T, accuracy: 0.95 },
        { id: "r2", step_id: "S1", user_id: "u3", created_at: T2, accuracy: 0.7 },
      ],
    });
    expect(r.learners[0].cells["step:S1"]).toMatchObject({ bestPct: 95 });
  });

  it("not started learner is listed with empty cells", () => {
    const r = build({ learners: [L("u4", "Di")] });
    const l = r.learners[0];
    expect(l.completionPct).toBe(0);
    expect(l.quizAvg).toBeNull();
    expect(l.accuracyAvg).toBeNull();
    expect(l.cells["course:A"]).toMatchObject({ status: "not_started" });
    expect(l.cells["quiz:aq"]).toMatchObject({ status: "not_attempted" });
    expect(r.summary.avgAccuracyPct).toBeNull();
  });

  it("failed quiz, sign-off without result, sorted by name", () => {
    const r = build({
      learners: [L("u6", "zed"), L("u5", "Eve")],
      quizAttempts: [{ lesson_id: "aq", user_id: "u5", percentage: 40, passed: false }],
      stepProgress: [{ step_id: "S1", user_id: "u5", signed_off_at: T, cleared_at: null }],
    });
    expect(r.learners.map((l) => l.name)).toEqual(["Eve", "zed"]);
    expect(r.learners[0].cells["quiz:aq"]).toMatchObject({ status: "failed", bestPct: 40 });
    expect(r.learners[0].cells["step:S1"]).toMatchObject({ status: "signed_off", bestPct: null });
    expect(r.learners[0].accuracyAvg).toBeNull();
  });

  it("handles an empty path and no learners", () => {
    const r = buildPathReport({
      path: { id: "e", title: "E", courses: [], steps: [] },
      learners: [L("u7", "Fay")],
      assignments: [], quizAttempts: [], results: [], stepProgress: [],
    });
    expect(r.columns).toEqual([]);
    expect(r.learners[0].completionPct).toBe(0);
    expect(build({}).summary.learnerCount).toBe(0);
  });
});
