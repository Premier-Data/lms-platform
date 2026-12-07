// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it } from "vitest";
import { loadHistory } from "./load-history";
import type { FakeDb } from "../test-helpers/fake-supabase";
import { ADMIN, L1, L2, RESULT, STEP, depsFor, seed, viewerOf } from "../test-helpers/seed";

let db: FakeDb;
beforeEach(() => {
  ({ db } = seed());
  db.tables.accuracy_results.push({
    ...db.tables.accuracy_results[0], id: "r-l2", check_no: 1036, user_id: L2, created_at: "2026-05-02T00:00:00Z",
  });
  db.tables.accuracy_results.push({
    ...db.tables.accuracy_results[0], id: "r-l1b", check_no: 1037, user_id: L1, created_at: "2026-05-03T00:00:00Z",
  });
});

const load = (user: string, extra: any = {}) => {
  const d = depsFor(db, user);
  return loadHistory({ session: d.session, admin: d.admin, viewer: viewerOf(user), ...extra });
};

describe("loadHistory", () => {
  it("a learner sees only their own attempts, newest first, with attempt numbers", async () => {
    const r = await load(L1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.body.rows.map((x) => [x.check_no, x.attempt_no])).toEqual([[1037, 2], [1035, 1]]);
    expect(r.body.total).toBe(2);
    expect(r.body.rows[0]).toMatchObject({ learner_name: "Lee Learner", item_title: "Round 1 - Offensive", sport: "football", category: "specific_stats", template_name: "Offensive", stale: false });
  });

  it("an admin sees all attempts and may filter by learner", async () => {
    const all = await load(ADMIN);
    expect(all.ok && all.body.rows).toHaveLength(3);
    const one = await load(ADMIN, { learnerId: L2 });
    expect(one.ok && one.body.rows.map((x) => x.check_no)).toEqual([1036]);
  });

  it("a learner's learner filter is ignored", async () => {
    const r = await load(L1, { learnerId: L2 });
    expect(r.ok && r.body.rows.every((x) => x.learner_id === L1)).toBe(true);
  });

  it("is bounded: limit is capped at 500 and paging works", async () => {
    const r = await load(ADMIN, { limit: 9999 });
    expect(r.ok && r.body.limit).toBe(500);
    const p = await load(ADMIN, { limit: 2, offset: 2 });
    expect(p.ok && p.body.rows).toHaveLength(1);
    expect(p.ok && p.body.total).toBe(3);
  });

  it("counts open disputes", async () => {
    db.tables.accuracy_disputes.push({ id: 1, result_id: RESULT, status: "open", deleted_at: null, created_at: new Date().toISOString(), raised_by_user_id: L1 });
    const r = await load(L1);
    expect(r.ok && r.body.rows.find((x) => x.check_no === 1035)!.open_disputes).toBe(1);
  });

  it("marks stale attempts for admins only", async () => {
    db.tables.accuracy_item_masters[0].version = 3;
    const a = await load(ADMIN);
    expect(a.ok && a.body.rows.every((x) => x.stale)).toBe(true);
    const l = await load(L1);
    expect(l.ok && l.body.rows.some((x) => x.stale)).toBe(false);
  });
});

void STEP;
