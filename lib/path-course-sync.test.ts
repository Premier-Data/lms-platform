// @vitest-environment node
// Courses added to a path reach learners who were assigned the path earlier.
import { beforeEach, describe, expect, it } from "vitest";
import { adminClient, makeDb, type FakeDb } from "@/lib/accuracy/test-helpers/fake-supabase";


import { missingPairs, syncPathAssignments, syncUserPathAssignments } from "./path-course-sync";

const P = "path-1";
let db: FakeDb;
const rows = (u: string) => db.tables.course_assignments.filter((r) => r.user_id === u);

beforeEach(() => {
  db = makeDb({
    learning_paths: [{ id: P, title: "Aussie Rules" }],
    profiles: ["done", "fresh", "other", "ghost"].filter((u) => u !== "ghost").map((id) => ({ id })),
    // A, B were there at assign time; C, D were added later.
    learning_path_courses: ["A", "B", "C", "D"].map((c, i) => ({ path_id: P, course_id: c, position: i })),
    learning_path_assignments: [
      { path_id: P, user_id: "done", completed_at: "2026-01-01T00:00:00Z" },
      { path_id: P, user_id: "fresh", completed_at: null },
      { path_id: P, user_id: "ghost", completed_at: null }, // no profile
    ],
    course_assignments: [
      { id: "1", user_id: "done", course_id: "A", status: "completed", progress: { completed_lessons: ["l1"] } },
      { id: "2", user_id: "done", course_id: "B", status: "completed", progress: { completed_lessons: ["l2"] } },
      { id: "3", user_id: "fresh", course_id: "A", status: "in_progress", progress: { completed_lessons: [] } },
      { id: "4", user_id: "other", course_id: "A", status: "not_started" },
    ],
  });
});

describe("syncPathAssignments", () => {
  it("gives already-assigned learners the courses added later", async () => {
    expect(rows("done").map((r) => r.course_id)).toEqual(["A", "B"]); // the reported bug
    const res = await syncPathAssignments(adminClient(db), P);
    expect(res.error).toBeNull();
    expect(rows("done").map((r) => r.course_id).sort()).toEqual(["A", "B", "C", "D"]);
    expect(rows("fresh").map((r) => r.course_id).sort()).toEqual(["A", "B", "C", "D"]);
    expect(rows("done").find((r) => r.course_id === "C")?.status).toBe("not_started");
  });

  it("keeps existing rows (status, progress) and does not duplicate or touch non-path users", async () => {
    await syncPathAssignments(adminClient(db), P);
    const a = db.tables.course_assignments.find((r) => r.id === "1")!;
    expect(a.status).toBe("completed");
    expect(a.progress).toEqual({ completed_lessons: ["l1"] });
    expect(rows("fresh").filter((r) => r.course_id === "A")).toHaveLength(1);
    expect(rows("other")).toHaveLength(1);
  });

  it("adds rows for completed learners without changing their completed path status, and is idempotent", async () => {
    const first = await syncPathAssignments(adminClient(db), P);
    expect([...first.created.keys()].sort()).toEqual(["done", "fresh"]);
    expect(db.tables.learning_path_assignments.find((r) => r.user_id === "done")!.completed_at).toBe("2026-01-01T00:00:00Z");
    const count = db.tables.course_assignments.length;
    const second = await syncPathAssignments(adminClient(db), P);
    expect(second.created.size).toBe(0);
    expect(db.tables.course_assignments).toHaveLength(count);
  });

  it("leaves assignments alone when a course is removed or the order changes", async () => {
    await syncPathAssignments(adminClient(db), P);
    const before = JSON.stringify(db.tables.course_assignments);
    db.tables.learning_path_courses = [
      { path_id: P, course_id: "D", position: 0 },
      { path_id: P, course_id: "A", position: 1 },
    ];
    await syncPathAssignments(adminClient(db), P);
    expect(JSON.stringify(db.tables.course_assignments)).toBe(before);
  });

  it("skips learners with no profile instead of failing", async () => {
    const res = await syncPathAssignments(adminClient(db), P);
    expect(res.error).toBeNull();
    expect(rows("ghost")).toHaveLength(0);
  });
  it("reports a failure so the save can be retried", async () => {
    db.fail = (t, op) => (t === "course_assignments" && op === "insert" ? "boom" : null);
    const res = await syncPathAssignments(adminClient(db), P);
    expect(res.error).toBe("boom");
  });
});

describe("missingPairs", () => {
  it("lists only absent pairs", () => {
    expect(missingPairs(["u"], ["a", "b"], [{ user_id: "u", course_id: "a" }])).toEqual([{ user_id: "u", course_id: "b" }]);
  });
});

describe("syncUserPathAssignments (load-time heal)", () => {
  it("gives one learner the courses missing from their paths, and nobody else", async () => {
    await syncUserPathAssignments(adminClient(db), "done");
    expect(rows("done").map((r) => r.course_id).sort()).toEqual(["A", "B", "C", "D"]);
    expect(rows("fresh").map((r) => r.course_id)).toEqual(["A"]);
    expect(rows("done").find((r) => r.course_id === "A")!.status).toBe("completed");
    await syncUserPathAssignments(adminClient(db), "done");
    expect(rows("done")).toHaveLength(4);
  });
  it("does nothing for a learner with no path and never throws", async () => {
    await syncUserPathAssignments(adminClient(db), "other");
    expect(rows("other")).toHaveLength(1);
    db.fail = () => "boom";
    await expect(syncUserPathAssignments(adminClient(db), "done")).resolves.toBeUndefined();
  });
});
