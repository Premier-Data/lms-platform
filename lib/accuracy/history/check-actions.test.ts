// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it } from "vitest";
import { handleHistoryAction } from "./check-actions";
import { loadHistory } from "./load-history";
import type { FakeDb } from "../test-helpers/fake-supabase";
import { ADMIN, L1, L2, depsFor, seed, viewerOf } from "../test-helpers/seed";

let db: FakeDb;
beforeEach(() => {
  ({ db } = seed());
  db.tables.accuracy_results.push({ ...db.tables.accuracy_results[0], id: "r-l2", check_no: 1036, user_id: L2, created_at: "2026-05-02T00:00:00Z" });
  db.tables.accuracy_results.push({ ...db.tables.accuracy_results[0], id: "r-l1b", check_no: 1037, user_id: L1, created_at: "2026-05-03T00:00:00Z" });
});

const list = async (user: string, extra: any = {}) => {
  const d = depsFor(db, user);
  const r = await loadHistory({ session: d.session, admin: d.admin, viewer: viewerOf(user), ...extra });
  return r.ok ? r.body.rows.map((x) => x.check_no) : r;
};
const act = (user: string, body: any) => {
  const d = depsFor(db, user);
  return handleHistoryAction({ admin: d.admin, viewer: viewerOf(user) }, body);
};
const row = (n: number) => db.tables.accuracy_results.find((r) => r.check_no === n)!;
const writes = () => db.log.filter((l) => l.op !== "select").length;

describe("delete and restore", () => {
  it("a deleted check disappears from the history list and the deleted list has it", async () => {
    const files = JSON.stringify(db.tables.accuracy_result_files);
    const masters = JSON.stringify(db.tables.accuracy_item_masters);
    const r = await act(ADMIN, { action: "delete", check_no: 1037 });
    expect(r).toEqual({ status: 200, body: { ok: true, changed: true } });
    expect(row(1037)).toMatchObject({ deleted_by: "Ada Admin" });
    expect(typeof row(1037).deleted_at).toBe("string");
    expect(await list(ADMIN)).toEqual([1036, 1035]);
    expect(await list(L1)).toEqual([1035]);
    expect(await list(ADMIN, { deleted: true })).toEqual([1037]);
    // Nothing else is touched.
    expect(JSON.stringify(db.tables.accuracy_result_files)).toBe(files);
    expect(JSON.stringify(db.tables.accuracy_item_masters)).toBe(masters);
    expect(db.tables.accuracy_results).toHaveLength(3);
  });

  it("restore brings the check back", async () => {
    await act(ADMIN, { action: "delete", check_no: 1037 });
    const r = await act(ADMIN, { action: "restore", check_no: 1037 });
    expect(r).toEqual({ status: 200, body: { ok: true, changed: true } });
    expect(row(1037)).toMatchObject({ deleted_at: null, deleted_by: null });
    expect(await list(ADMIN)).toEqual([1037, 1036, 1035]);
    expect(await list(L1)).toEqual([1037, 1035]);
    expect(await list(ADMIN, { deleted: true })).toEqual([]);
  });

  it("deleting twice is a no-op, an unknown check is 404, a bad number is 400", async () => {
    await act(ADMIN, { action: "delete", check_no: 1037 });
    const at = row(1037).deleted_at;
    expect((await act(ADMIN, { action: "delete", check_no: 1037 })).body).toEqual({ ok: true, changed: false });
    expect(row(1037).deleted_at).toBe(at);
    expect((await act(ADMIN, { action: "restore", check_no: 1035 })).body).toEqual({ ok: true, changed: false });
    expect((await act(ADMIN, { action: "delete", check_no: 9999 })).status).toBe(404);
    expect((await act(ADMIN, { action: "delete", check_no: "abc" })).status).toBe(400);
    expect((await act(ADMIN, { action: "wipe", check_no: 1037 })).status).toBe(400);
    expect((await act(ADMIN, null)).status).toBe(400);
  });

  it("a learner cannot delete, restore or set a category, even on their own check", async () => {
    await act(ADMIN, { action: "delete", check_no: 1037 });
    const before = JSON.stringify(db.tables.accuracy_results);
    const logged = db.log.length;
    for (const body of [
      { action: "delete", check_no: 1035 },
      { action: "restore", check_no: 1037 },
      { action: "set_category", check_no: 1035, category: "golden_accuracy" },
    ]) {
      expect(await act(L1, body)).toEqual({ status: 403, body: { error: "Forbidden" } });
    }
    expect(JSON.stringify(db.tables.accuracy_results)).toBe(before);
    // The handler refused before running any query.
    expect(db.log.length).toBe(logged);
    expect(writes()).toBe(1);
  });

  it("a learner cannot list deleted checks", async () => {
    expect(await list(L1, { deleted: true })).toEqual({ ok: false, error: "Forbidden" });
  });
});

describe("category", () => {
  it("an override shows in the row and null falls back to the item's category", async () => {
    const d = depsFor(db, ADMIN);
    const cat = async () => {
      const r = await loadHistory({ session: d.session, admin: d.admin, viewer: viewerOf(ADMIN) });
      return r.ok ? r.body.rows.find((x) => x.check_no === 1035)!.category : "error";
    };
    expect(await cat()).toBe("specific_stats");
    expect((await act(ADMIN, { action: "set_category", check_no: 1035, category: "golden_accuracy" })).status).toBe(200);
    expect(await cat()).toBe("golden_accuracy");
    expect((await act(ADMIN, { action: "set_category", check_no: 1035, category: null })).status).toBe(200);
    expect(await cat()).toBe("specific_stats");
    expect((await act(ADMIN, { action: "set_category", check_no: 1035, category: "bogus" })).status).toBe(400);
    expect((await act(ADMIN, { action: "set_category", check_no: 1035 })).status).toBe(400);
  });
});

describe("before migration 013", () => {
  it("lists the checks with deleteReady false when the new columns are missing", async () => {
    let first = true;
    db.fail = (table, op) => {
      if (table !== "accuracy_results" || op !== "select" || !first) return null;
      first = false;
      return "column accuracy_results.deleted_at does not exist";
    };
    const d = depsFor(db, ADMIN);
    const r = await loadHistory({ session: d.session, admin: d.admin, viewer: viewerOf(ADMIN) });
    expect(r.ok && r.body.deleteReady).toBe(false);
    expect(r.ok && r.body.rows.map((x) => x.check_no)).toEqual([1037, 1036, 1035]);
  });
});
