// @vitest-environment node
// masters/save and masters/regrade with a fake database.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it } from "vitest";
import { handleMasterRegrade, handleMasterSave } from "./masters-handlers";
import type { FakeDb } from "./test-helpers/fake-supabase";
import { ADMIN, ITEM, L1, OFFENSIVE, RESULT, RESULT2, V1, depsFor, seed, learnerText } from "./test-helpers/seed";

let db: FakeDb;
let graded: ReturnType<typeof seed>["graded"];
let notified: any[];
beforeEach(() => {
  ({ db, graded } = seed());
  notified = [];
});

const save = (user: string, body: any, now?: Date) =>
  handleMasterSave({ ...(depsFor(db, user, notified) as any), now }, body);
const fixTarget = () => graded.result.rows.find((r) => r.status === "wrong_stat")!.master!;
const fixBody = (over: any = {}) => ({
  item_id: ITEM,
  expected_version: 1,
  edits: { fixed: [{ uid: fixTarget().id, teamName: "Fixed FC" }], removed: [], added: [] },
  scope_codes: OFFENSIVE,
  result_id: RESULT,
  ...over,
});
const versions = () => db.tables.accuracy_master_versions.filter((v) => v.item_id === ITEM);
const masterRow = () => db.tables.accuracy_item_masters[0];

describe("POST masters/save", () => {
  it("a learner gets 403 and nothing is written", async () => {
    const r = await save(L1, fixBody());
    expect(r.status).toBe(403);
    expect(masterRow().version).toBe(1);
  });

  it("an admin saves a new version, marks it edit, regrades the viewed attempt", async () => {
    const r = await save(ADMIN, fixBody({ reason: "coder fix" }));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ version: 2, regradedResult: { updated: 1, failed: 0 }, dispute: null });
    expect(masterRow().version).toBe(2);
    const v2 = versions().find((v) => v.version === 2)!;
    expect(v2).toMatchObject({ source: "edit", created_by: ADMIN, reason: "coder fix" });
    expect(db.tables.accuracy_results[0]).toMatchObject({ graded_with_version: 2, master_version_id: v2.id });
    expect(r.body.staleRemaining).toBe(0);
  });

  it("400 for a malformed editable field instead of throwing", async () => {
    const uid = fixTarget().id;
    const bad: any[] = [
      { fixed: [{ uid, statTypeCode: 5 }], removed: [], added: [] },
      { fixed: [{ uid, statTypeName: {} }], removed: [], added: [] },
      { fixed: [{ uid, playerName: 7 }], removed: [], added: [] },
      { fixed: [{ uid, teamName: ["x"] }], removed: [], added: [] },
      { fixed: [{ uid, playerNumber: "9" }], removed: [], added: [] },
      { fixed: [{ uid, relativeTime: "3" }], removed: [], added: [] },
      { fixed: [{ uid, relativeTime: null }], removed: [], added: [] },
      { fixed: [], removed: [], added: [{ uid: "n1", statTypeCode: 1, statTypeName: "Pass", relativeTime: 1 }] },
      { fixed: [], removed: [], added: [{ uid: "n1", statTypeCode: "Pass", statTypeName: "Pass" }] },
    ];
    for (const edits of bad) {
      const r = await save(ADMIN, fixBody({ edits }));
      expect(r.status).toBe(400);
      expect(r.body.error).toBe("invalid_edits");
    }
    expect(masterRow().version).toBe(1);
  });  it("409 master_changed on a stale expected_version", async () => {
    const r = await save(ADMIN, fixBody({ expected_version: 5 }));
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ error: "master_changed", currentVersion: 1 });
  });

  it("422 for an unknown uid and for an out-of-scope stat", async () => {
    const a = await save(ADMIN, fixBody({ edits: { fixed: [], removed: ["nope"], added: [] } }));
    expect(a.status).toBe(422);
    expect(a.body.error).toBe("edit_target_missing");
    const b = await save(ADMIN, fixBody({ edits: { fixed: [{ uid: fixTarget().id, statTypeCode: "Header" }], removed: [], added: [] } }));
    expect(b.status).toBe(422);
    expect(b.body.error).toBe("edit_out_of_scope");
  });

  it("400 for a body with neither edits nor repair_version", async () => {
    const r = await save(ADMIN, { item_id: ITEM, expected_version: 1, scope_codes: [] });
    expect(r.status).toBe(400);
    const r2 = await save(ADMIN, { item_id: ITEM, scope_codes: [] });
    expect(r2.status).toBe(400);
  });

  it("unchanged merged text returns unchanged, writes nothing and leaves an upload version labelled upload", async () => {
    versions()[0].source = "upload";
    const r = await save(ADMIN, fixBody({ edits: { fixed: [], removed: [], added: [] }, dispute_id: 1 }));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ version: 1, unchanged: true, regradedResult: null, dispute: null });
    expect(masterRow().version).toBe(1);
    expect(versions()).toHaveLength(1);
    expect(versions()[0].source).toBe("upload");
  });

  it("rejects an attempt of another item without regrading it", async () => {
    db.tables.path_accuracy_steps.push({ id: "other-step", item_id: "other-item" });
    db.tables.accuracy_results.push({ ...db.tables.accuracy_results[0], id: RESULT2, step_id: "other-step", check_no: 2000 });
    const r = await save(ADMIN, fixBody({ result_id: RESULT2 }));
    expect(r.body.regradedResult).toBeNull();
  });
});

describe("R5-1: version metadata repair", () => {
  const failMetadata = () => {
    let first = true;
    db.fail = (table, op, values: any) => {
      if (table === "accuracy_master_versions" && op === "update" && values?.source === "edit" && first) {
        first = false;
        return "boom";
      }
      return null;
    };
  };

  async function failingSave(disputeId?: number) {
    failMetadata();
    return save(ADMIN, fixBody(disputeId ? { dispute_id: disputeId } : {}));
  }

  function openDispute(): number {
    db.tables.accuracy_disputes.push({
      id: 7, result_id: RESULT, instance_id: fixTarget().id, side: "master", status: "open", created_at: "2026-01-01T00:00:00Z",
      raised_by: "Lee", raised_by_user_id: L1, deleted_at: null, resolved_master_version: null,
    });
    return 7;
  }

  it("(a) step 6 fails: 500 with the new version, then the repair finishes without touching the master", async () => {
    const d = openDispute();
    const first = await failingSave(d);
    expect(first.status).toBe(500);
    expect(first.body).toMatchObject({ error: "version_metadata_failed", version: 2 });
    expect(masterRow().version).toBe(2);
    db.log.length = 0;
    const retry = await save(ADMIN, { item_id: ITEM, repair_version: 2, dispute_id: d, result_id: RESULT, scope_codes: OFFENSIVE });
    expect(retry.status).toBe(200);
    expect(retry.body).toMatchObject({ version: 2, dispute: "confirmed" });
    expect(versions().find((v) => v.version === 2)!.source).toBe("edit");
    expect(db.tables.accuracy_disputes[0]).toMatchObject({ status: "confirmed", resolved_master_version: 2 });
    expect(db.log.some((l) => l.table === "accuracy_item_masters" && l.op !== "select")).toBe(false);
  });

  it("(b) a repair for a version that is not current is 409", async () => {
    await failingSave();
    const r = await save(ADMIN, { item_id: ITEM, repair_version: 1, scope_codes: [] });
    expect(r.status).toBe(409);
    expect(r.body.error).toBe("repair_not_applicable");
  });

  it("(c) a repair for an upload version older than 10 minutes is 409", async () => {
    await failingSave();
    const later = new Date(Date.now() + 11 * 60_000);
    const r = await save(ADMIN, { item_id: ITEM, repair_version: 2, scope_codes: [] }, later);
    expect(r.status).toBe(409);
  });

  it("(d) a repair for a version whose source is already edit is 409", async () => {
    await save(ADMIN, fixBody());
    const r = await save(ADMIN, { item_id: ITEM, repair_version: 2, scope_codes: [] });
    expect(r.status).toBe(409);
    expect(r.body.error).toBe("repair_not_applicable");
  });

  it("(e) a learner cannot repair", async () => {
    await failingSave();
    expect((await save(L1, { item_id: ITEM, repair_version: 2, scope_codes: [] })).status).toBe(403);
  });
});

describe("POST masters/regrade", () => {
  const regrade = (user: string, body: any) => handleMasterRegrade(depsFor(db, user) as any, body);

  function addStale(n: number) {
    for (let i = 0; i < n; i++) {
      const id = `00000000-0000-4000-8000-${String(100 + i).padStart(12, "0")}`;
      db.tables.accuracy_results.push({
        ...db.tables.accuracy_results[0], id, check_no: 3000 + i, master_version_id: null, graded_with_version: null, accuracy: 0,
      });
      db.tables.accuracy_result_files.push({ result_id: id, learner_json: learnerText });
    }
  }

  it("a learner gets 403", async () => {
    expect((await regrade(L1, { item_id: ITEM })).status).toBe(403);
  });

  it("regrades only stale attempts, 25 per batch by default, and reaches remaining 0", async () => {
    addStale(30);
    const first = await regrade(ADMIN, { item_id: ITEM });
    expect(first.body).toMatchObject({ updated: 25, failed: 0, remaining: 5 });
    const second = await regrade(ADMIN, { item_id: ITEM, after_id: first.body.nextAfterId });
    expect(second.body).toMatchObject({ updated: 5, remaining: 0 });
    const again = await regrade(ADMIN, { item_id: ITEM });
    expect(again.body).toMatchObject({ updated: 0, remaining: 0 });
    const r = db.tables.accuracy_results.find((x) => x.check_no === 3000)!;
    expect(r.master_version_id).toBe(V1);
    expect(r.accuracy).toBeCloseTo(5 / 9, 5);
  });

  it("limit is capped at 50 and validated", async () => {
    expect((await regrade(ADMIN, { item_id: ITEM, limit: 51 })).status).toBe(400);
    addStale(60);
    const r = await regrade(ADMIN, { item_id: ITEM, limit: 50 });
    expect(r.body.updated).toBe(50);
  });

  it("a failure is counted and skipped by the cursor so the loop converges", async () => {
    addStale(3);
    db.tables.accuracy_result_files = db.tables.accuracy_result_files.filter((f) => f.result_id !== db.tables.accuracy_results[2].id);
    const r = await regrade(ADMIN, { item_id: ITEM });
    expect(r.body).toMatchObject({ updated: 2, failed: 1 });
    const next = await regrade(ADMIN, { item_id: ITEM, after_id: r.body.nextAfterId });
    expect(next.body.updated).toBe(0);
    expect(r.body.remaining).toBe(0);
  });

  it("the time budget returns early with remaining > 0", async () => {
    addStale(10);
    const { regradeBatch } = await import("./regrade");
    let t = 0;
    const out = await regradeBatch(depsFor(db, ADMIN).admin, ITEM, { now: () => (t += 10_000), budgetMs: 20_000 });
    expect(out.updated).toBeLessThan(10);
    expect(out.remaining).toBeGreaterThan(0);
  });

  it("the result_id form regrades one attempt against the current master", async () => {
    addStale(1);
    const id = db.tables.accuracy_results[1].id;
    const r = await regrade(ADMIN, { result_id: id });
    expect(r.body).toMatchObject({ updated: 1, failed: 0 });
    expect(db.tables.accuracy_results[1].graded_with_version).toBe(1);
  });
});
