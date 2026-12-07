// @vitest-environment node
// R5-1: a 500 version_metadata_failed is repaired with one retry that carries repair_version only.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getAccuracyCheckById, instancesFromRaw, propagateMasterCorrection } from "./api/accuracyChecks";
import { serializeInstancesToJson } from "./api/serialize";
import { PORT } from "./context";
import { resetPortState, setPortState } from "./port-state";
import { resetRegistry } from "./registry";
import { installFakeServer } from "../test-helpers/fake-server";
import type { FakeDb } from "../test-helpers/fake-supabase";
import { ADMIN, seed } from "../test-helpers/seed";

let db: FakeDb;
let server: ReturnType<typeof installFakeServer>;
beforeEach(() => {
  ({ db } = seed());
  resetRegistry();
  resetPortState();
  setPortState({ isAdmin: true });
  server = installFakeServer(db, ADMIN);
});
afterEach(() => server.restore());

const saves = () => server.calls.filter((c) => c.url === "/api/admin/accuracy/masters/save");

async function run() {
  const check = (await getAccuracyCheckById(1035))!;
  const list = instancesFromRaw(check.xml_master);
  return propagateMasterCorrection(
    check.file_name_master!,
    serializeInstancesToJson(list.map((i, k) => (k === 0 ? { ...i, team: "A FC" } : i))),
    { disputeId: 9 }
  );
}

describe("propagateMasterCorrection repair", () => {
  it("retries once with repair_version only, no edits and no expected_version, then resolves", async () => {
    let n = 0;
    server.override((c) => {
      if (c.url !== "/api/admin/accuracy/masters/save") return null;
      n += 1;
      return n === 1 ? server.json(500, { error: "version_metadata_failed", version: 7 }) : server.json(200, { version: 7, regradedResult: { updated: 1, failed: 0 }, staleRemaining: 0, dispute: "confirmed" });
    });
    const res = await run();
    expect(saves()).toHaveLength(2);
    const retry = saves()[1].body;
    expect(retry.repair_version).toBe(7);
    expect("edits" in retry).toBe(false);
    expect("expected_version" in retry).toBe(false);
    expect(retry).toMatchObject({ item_id: expect.any(String), dispute_id: 9, result_id: expect.any(String) });
    expect(res.updated).toBe(1);
  });

  it("a second 500 throws and masterSaved stays false", async () => {
    server.override((c) => (c.url === "/api/admin/accuracy/masters/save" ? server.json(500, { error: "version_metadata_failed", version: 7 }) : null));
    await expect(run()).rejects.toThrow();
    expect(saves()).toHaveLength(2);
    expect(PORT.masterSaved).toBe(false);
  });

  it("a 409 repair_not_applicable throws a readable error", async () => {
    let n = 0;
    server.override((c) => {
      if (c.url !== "/api/admin/accuracy/masters/save") return null;
      n += 1;
      return n === 1 ? server.json(500, { error: "version_metadata_failed", version: 7 }) : server.json(409, { error: "repair_not_applicable" });
    });
    await expect(run()).rejects.toThrow(/Reload the check/);
  });

  it("a 409 master_changed throws a readable error and is not retried", async () => {
    server.override((c) => (c.url === "/api/admin/accuracy/masters/save" ? server.json(409, { error: "master_changed", currentVersion: 3 }) : null));
    await expect(run()).rejects.toThrow(/master changed/i);
    expect(saves()).toHaveLength(1);
  });

  it("with the real handler: first write fails on the version note, the retry completes it", async () => {
    let first = true;
    db.fail = (table, op, values: any) => {
      if (table === "accuracy_master_versions" && op === "update" && values?.source === "edit" && first) {
        first = false;
        return "boom";
      }
      return null;
    };
    db.tables.accuracy_disputes.push({
      id: 9, result_id: db.tables.accuracy_results[0].id, status: "open", deleted_at: null, created_at: "2026-01-01T00:00:00Z",
      raised_by_user_id: "u", raised_by: "x", resolved_master_version: null,
    });
    await run();
    const [a, b] = saves();
    expect(a.body.expected_version).toBe(1);
    expect(b.body.repair_version).toBe(2);
    expect(db.tables.accuracy_master_versions.find((v) => v.version === 2)!.source).toBe("edit");
    expect(db.tables.accuracy_disputes[0]).toMatchObject({ status: "confirmed", resolved_master_version: 2 });
    expect(PORT.masterSaved).toBe(true);
  });
});
