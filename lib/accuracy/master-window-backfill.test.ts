// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it } from "vitest";
import { hasXmlWindowMarker } from "./compare/grade";
import { withXmlWindow } from "./master-window";
import { handleBackfillApply, handleBackfillPlan } from "./master-window-backfill";
import type { FakeDb } from "./test-helpers/fake-supabase";
import { ADMIN, ITEM, L1, RESULT, STEP, depsFor, masterText, seed, viewerOf } from "./test-helpers/seed";

const ITEM_MARKED = "11111111-1111-4111-8111-111111111112";
const ITEM_BAD = "11111111-1111-4111-8111-111111111113";
const STEP_MARKED = "22222222-2222-4222-8222-222222222223";
const STEP_BAD = "22222222-2222-4222-8222-222222222224";
const WRITES = ["insert", "update", "delete", "upsert"];

let db: FakeDb;

function addItem(id: string, stepId: string, resultId: string, checkNo: number, masterJson: string) {
  const t = db.tables;
  t.accuracy_items.push({ ...t.accuracy_items[0], id, title: `Item ${checkNo}` });
  t.path_accuracy_steps.push({ id: stepId, item_id: id });
  t.accuracy_item_masters.push({ item_id: id, file_name: "m.json", master_json: masterJson, version: 1, uploaded_by: null });
  const v = `55555555-5555-4555-8555-${String(checkNo).padStart(12, "0")}`;
  t.accuracy_master_versions.push({ ...t.accuracy_master_versions[0], id: v, item_id: id, master_json: masterJson });
  t.accuracy_results.push({ ...t.accuracy_results[0], id: resultId, check_no: checkNo, step_id: stepId, master_version_id: v });
  t.accuracy_result_files.push({ ...t.accuracy_result_files[0], result_id: resultId });
}

beforeEach(() => {
  ({ db } = seed());
  addItem(ITEM_MARKED, STEP_MARKED, "44444444-4444-4444-8444-444444444451", 2001, withXmlWindow(masterText, true));
  addItem(ITEM_BAD, STEP_BAD, "44444444-4444-4444-8444-444444444452", 2002, "not json");
});

const asAdmin = () => {
  const d = depsFor(db, ADMIN);
  return { admin: d.admin, viewer: viewerOf(ADMIN) };
};
const snapshot = () => JSON.stringify(db.tables);
const master = (id: string) => db.tables.accuracy_item_masters.find((m) => m.item_id === id)!;
const apply = (id: string) => handleBackfillApply(asAdmin(), { item_id: id });

describe("xml window backfill", () => {
  it("dry run lists only unmarked and unsupported masters and writes nothing", async () => {
    const before = snapshot();
    const logStart = db.log.length;
    const r = await handleBackfillPlan(asAdmin());
    expect(r.status).toBe(200);
    const body = r.body as any;
    expect(body.totals).toEqual({ masters: 3, alreadyMarked: 1, unsupported: 1, toMark: 1, attemptsToRegrade: 1 });
    expect(body.items.map((i: any) => [i.itemId, i.state, i.attempts])).toEqual([
      [ITEM, "unmarked", 1],
      [ITEM_BAD, "unsupported", 1],
    ]);
    expect(db.log.slice(logStart).filter((l) => WRITES.includes(l.op))).toEqual([]);
    expect(snapshot()).toBe(before);
  });

  it("apply marks the master, makes a version and regrades the attempt", async () => {
    const otherBefore = JSON.stringify([master(ITEM_MARKED), master(ITEM_BAD)]);
    const r = await apply(ITEM);
    expect(r.body).toMatchObject({ itemId: ITEM, status: "marked", version: 2, regraded: 1, failed: 0, remaining: 0 });
    expect(hasXmlWindowMarker(master(ITEM).master_json)).toBe(true);
    expect(master(ITEM).version).toBe(2);
    const v2 = db.tables.accuracy_master_versions.find((v) => v.item_id === ITEM && v.version === 2)!;
    expect(v2).toBeTruthy();
    const res = db.tables.accuracy_results.find((x) => x.id === RESULT)!;
    expect(res.graded_with_version).toBe(2);
    expect(res.master_version_id).toBe(v2.id);
    expect(JSON.stringify([master(ITEM_MARKED), master(ITEM_BAD)])).toBe(otherBefore);
  });

  it("is idempotent: a second plan lists no unmarked master and a second apply is skipped", async () => {
    await apply(ITEM);
    const plan = (await handleBackfillPlan(asAdmin())).body as any;
    expect(plan.items.map((i: any) => i.state)).toEqual(["unsupported"]);
    expect(plan.totals.toMark).toBe(0);
    expect(plan.totals.alreadyMarked).toBe(2);
    const versions = db.tables.accuracy_master_versions.length;
    const logStart = db.log.length;
    const again = await apply(ITEM);
    expect(again.body).toMatchObject({ status: "skipped", reason: "already_marked" });
    expect(master(ITEM).version).toBe(2);
    expect(db.tables.accuracy_master_versions.length).toBe(versions);
    expect(db.log.slice(logStart).filter((l) => WRITES.includes(l.op))).toEqual([]);
  });

  it("a master that is not a JSON object is reported as failed and left unchanged", async () => {
    const r = await apply(ITEM_BAD);
    expect(r.body).toMatchObject({ status: "failed" });
    expect((r.body as any).error).toBeTruthy();
    expect(master(ITEM_BAD).master_json).toBe("not json");
    expect(master(ITEM_BAD).version).toBe(1);
  });

  it("refuses non-admins and writes nothing", async () => {
    const d = depsFor(db, L1);
    const deps = { admin: d.admin, viewer: viewerOf(L1) };
    const before = snapshot();
    const a = await handleBackfillPlan(deps);
    const b = await handleBackfillApply(deps, { item_id: ITEM });
    expect([a.status, b.status]).toEqual([403, 403]);
    expect(snapshot()).toBe(before);
  });

  it("rejects an invalid item_id", async () => {
    const r = await handleBackfillApply(asAdmin(), { item_id: "x" });
    expect(r).toEqual({ status: 400, body: { error: "invalid_item_id" } });
  });

  it("counts a failed regrade and still regrades the other attempts", async () => {
    db.tables.accuracy_results.push({ ...db.tables.accuracy_results[0], id: "44444444-4444-4444-8444-444444444460", check_no: 3001, step_id: STEP });
    db.tables.accuracy_result_files.push({ result_id: "44444444-4444-4444-8444-444444444460", learner_json: db.tables.accuracy_result_files[0].learner_json });
    db.tables.accuracy_result_files = db.tables.accuracy_result_files.filter((f) => f.result_id !== RESULT);
    const r = await apply(ITEM);
    expect(r.body).toMatchObject({ status: "marked", regraded: 1, failed: 1, remaining: 0 });
    const ok = db.tables.accuracy_results.find((x) => x.id === "44444444-4444-4444-8444-444444444460")!;
    expect(ok.graded_with_version).toBe(2);
  });
});
