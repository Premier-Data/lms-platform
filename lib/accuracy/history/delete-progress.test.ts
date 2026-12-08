// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
// Deleting a check removes it from the learner's progress; restoring brings it back.
import { beforeEach, describe, expect, it } from "vitest";
import { loadEvaluations } from "../admin-data";
import { loadCheck } from "../compare-data/load-check";
import { handleDisputePost } from "../disputes/handlers";
import { loadDisputesForCheck } from "../disputes/load-disputes";
import { loadLearnerPaths } from "../load-learner-paths";
import { stepCounts } from "../learner-paths";
import { handleHistoryAction } from "./check-actions";
import { loadHistory } from "./load-history";
import type { FakeDb } from "../test-helpers/fake-supabase";
import { ADMIN, ITEM, L1, L2, STEP, depsFor, seed, viewerOf } from "../test-helpers/seed";

const PATH = "path-1";
let db: FakeDb;

beforeEach(() => {
  ({ db } = seed());
  // Check 1035 is L1's only attempt on the step. L2 has a check on the same step.
  db.tables.accuracy_results.push({ ...db.tables.accuracy_results[0], id: "r-l2", check_no: 1036, user_id: L2, created_at: "2026-05-02T00:00:00Z" });
  db.tables.path_accuracy_steps = [{ id: STEP, item_id: ITEM, path_id: PATH, after_course_position: 0, seq: 1, pass_mark: null, accuracy_items: { id: ITEM } }];
  db.tables.learning_path_assignments = [
    { path_id: PATH, user_id: L1 },
    { path_id: PATH, user_id: L2 },
  ];
  db.tables.learning_path_courses = [];
  db.tables.path_step_progress = [];
});

const act = (action: "delete" | "restore", checkNo: number) => {
  const d = depsFor(db, ADMIN);
  return handleHistoryAction({ admin: d.admin, viewer: viewerOf(ADMIN) }, { action, check_no: checkNo });
};
const paths = async (user: string) => {
  const d = depsFor(db, user);
  return loadLearnerPaths(d.session, user, new Map());
};
const stepOf = async (user: string) => (await paths(user))[0].evaluations.get(STEP)!;
const counts = async (user: string) => stepCounts(await paths(user));

describe("learning path progress", () => {
  it("deleting the only passing check puts the step back to not complete and progress drops", async () => {
    expect(await counts(L1)).toEqual({ done: 1, total: 1 });
    expect((await stepOf(L1)).complete).toBe(true);
    expect((await paths(L1))[0].items.every((i) => i.complete)).toBe(true);

    await act("delete", 1035);

    const ev = await stepOf(L1);
    expect(ev).toMatchObject({ complete: false, status: "not_started", attempts: 0, current: null });
    expect(await counts(L1)).toEqual({ done: 0, total: 1 });
    expect((await paths(L1))[0].items.some((i) => !i.complete)).toBe(true);
  });

  it("restoring brings the step back exactly as before", async () => {
    const before = await paths(L1);
    await act("delete", 1035);
    await act("restore", 1035);
    const after = await paths(L1);
    expect(after[0].items).toEqual(before[0].items);
    expect([...after[0].evaluations]).toEqual([...before[0].evaluations]);
    expect(await counts(L1)).toEqual({ done: 1, total: 1 });
  });

  it("other learners are unaffected", async () => {
    const l2Before = await paths(L2);
    await act("delete", 1035);
    const l2After = await paths(L2);
    expect(l2After[0].items).toEqual(l2Before[0].items);
    expect((await stepOf(L2)).complete).toBe(true);
    expect(await counts(L2)).toEqual({ done: 1, total: 1 });
  });

  it("the pass state follows the newest live check", async () => {
    db.tables.path_accuracy_steps[0].pass_mark = 50;
    db.tables.accuracy_results[0].accuracy = 0.2;
    db.tables.accuracy_results[0].created_at = "2026-05-01T00:00:00Z";
    db.tables.accuracy_results.push({ ...db.tables.accuracy_results[0], id: "r-l1b", check_no: 1037, accuracy: 0.9, created_at: "2026-05-03T00:00:00Z" });
    const pass = async () => {
      const d = depsFor(db, L1);
      const p = (await loadLearnerPaths(d.session, L1, new Map()))[0];
      return p.evaluations.get(STEP)!;
    };
    expect(await pass()).toMatchObject({ attempts: 2, meetsPass: true });
    await act("delete", 1037);
    expect(await pass()).toMatchObject({ attempts: 1, meetsPass: false });
    await act("restore", 1037);
    expect(await pass()).toMatchObject({ attempts: 2, meetsPass: true });
  });

  it("an admin sign-off is a separate action and still completes the step", async () => {
    db.tables.path_step_progress.push({ step_id: STEP, user_id: L1, signed_off_at: "2026-05-04T00:00:00Z", cleared_at: null });
    await act("delete", 1035);
    expect((await stepOf(L1)).complete).toBe(true);
  });

  it("the admin progress view ignores a deleted check and shows it again after restore", async () => {
    const ev = async () => {
      const m = await loadEvaluations(depsFor(db, ADMIN).admin, [{ id: STEP, pass_mark: null } as any], [L1, L2]);
      return m;
    };
    await act("delete", 1035);
    let m = await ev();
    expect(m.get(`${STEP}:${L1}`)).toMatchObject({ complete: false, attempts: 0, checkNos: [] });
    expect(m.get(`${STEP}:${L2}`)).toMatchObject({ complete: true, attempts: 1, checkNos: [1036] });
    await act("restore", 1035);
    m = await ev();
    expect(m.get(`${STEP}:${L1}`)).toMatchObject({ complete: true, attempts: 1, checkNos: [1035] });
  });
});

describe("visibility of a deleted check", () => {
  const open = (user: string, checkNo = 1035) => {
    const d = depsFor(db, user);
    return loadCheck({ session: d.session, admin: d.admin, viewer: viewerOf(user), checkNo });
  };

  it("the learner gets 404 for it, the admin can still open it, restore reopens it for the learner", async () => {
    expect((await open(L1)).ok).toBe(true);
    await act("delete", 1035);
    expect(await open(L1)).toMatchObject({ ok: false, status: 404 });
    expect((await open(ADMIN)).ok).toBe(true);
    await act("restore", 1035);
    expect((await open(L1)).ok).toBe(true);
  });

  it("the learner's history and dispute list do not show it", async () => {
    await act("delete", 1035);
    const d = depsFor(db, L1);
    const h = await loadHistory({ session: d.session, admin: d.admin, viewer: viewerOf(L1) });
    expect(h.ok && h.body.rows).toEqual([]);
    expect(await loadDisputesForCheck({ session: d.session, checkNo: 1035 })).toEqual({ ok: true, disputes: [] });
  });

  it("the learner cannot raise a dispute on it", async () => {
    await act("delete", 1035);
    const deps = depsFor(db, L1);
    const r = await handleDisputePost(deps as any, { check_no: 1035, instance_id: "x", side: "master", reason: "wrong" });
    expect(r.status).toBe(404);
  });
});

describe("before migration 013", () => {
  it("progress still counts every check when deleted_at does not exist", async () => {
    db.fail = (table, op) => {
      if (table !== "accuracy_results" || op !== "select") return null;
      const last = db.log[db.log.length - 1];
      return last.filters.some((f) => f.col === "deleted_at") ? "column accuracy_results.deleted_at does not exist" : null;
    };
    expect(await counts(L1)).toEqual({ done: 1, total: 1 });
  });
});
