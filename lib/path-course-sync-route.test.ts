// @vitest-environment node
// PUT /api/admin/learning-paths gives learners already on the path the courses added to it.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminClient, makeDb, type FakeDb } from "@/lib/accuracy/test-helpers/fake-supabase";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => adminClient(db) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "admin-1" } } }) },
    from: () => ({ select: () => ({ eq: async () => ({ data: [{ role: "admin" }] }) }) }),
  }),
}));

import { PUT } from "@/app/api/admin/learning-paths/route";

const put = (body: unknown) =>
  PUT(new Request("http://x/api/admin/learning-paths", { method: "PUT", body: JSON.stringify(body) }));
const courseIdsOf = (u: string) =>
  db.tables.course_assignments.filter((r) => r.user_id === u).map((r) => r.course_id).sort();

beforeEach(() => {
  db = makeDb({
    learning_paths: [{ id: "p1", title: "Path" }],
    profiles: [{ id: "u1" }],
    learning_path_courses: [{ path_id: "p1", course_id: "A", position: 0 }],
    learning_path_assignments: [{ path_id: "p1", user_id: "u1", completed_at: null }],
    course_assignments: [{ id: "1", user_id: "u1", course_id: "A", status: "completed" }],
  });
});

describe("PUT /api/admin/learning-paths", () => {
  it("adds the new course to a learner assigned earlier", async () => {
    const res = await put({ id: "p1", course_ids: ["A", "B"] });
    expect(res.status).toBe(200);
    expect(courseIdsOf("u1")).toEqual(["A", "B"]);
    expect(db.tables.course_assignments.find((r) => r.course_id === "A")!.status).toBe("completed");
  });
  it("does not sync on a title-only save", async () => {
    db.tables.learning_path_courses.push({ path_id: "p1", course_id: "B", position: 1 });
    const res = await put({ id: "p1", title: "New title" });
    expect(res.status).toBe(200);
    expect(courseIdsOf("u1")).toEqual(["A"]);
  });
  it("answers 500 when updating learners fails, and a second save repairs it", async () => {
    db.fail = (t, op) => (t === "course_assignments" && op === "insert" ? "boom" : null);
    const res = await put({ id: "p1", course_ids: ["A", "B"] });
    expect(res.status).toBe(500);
    expect((await res.json()).error).toContain("Save again");
    db.fail = undefined;
    expect((await put({ id: "p1", course_ids: ["A", "B"] })).status).toBe(200);
    expect(courseIdsOf("u1")).toEqual(["A", "B"]);
  });
});

