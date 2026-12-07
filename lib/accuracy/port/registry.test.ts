// @vitest-environment node
// Check registry refresh after a save (round 3 MEDIUM 2).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getAccuracyCheckById, instancesFromRaw, propagateMasterCorrection } from "./api/accuracyChecks";
import { serializeInstancesToJson } from "./api/serialize";
import { PORT } from "./context";
import { setPortState, resetPortState } from "./port-state";
import { currentEntry, entryByCheckNo, entryForFile, resetRegistry } from "./registry";
import { installFakeServer } from "../test-helpers/fake-server";
import type { FakeDb } from "../test-helpers/fake-supabase";
import { ADMIN, L1, seed } from "../test-helpers/seed";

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

async function editTeam(name: string, which: number) {
  const check = (await getAccuracyCheckById(1035))!;
  const list = instancesFromRaw(check.xml_master);
  await propagateMasterCorrection(check.file_name_master!, serializeInstancesToJson(list.map((i, k) => (k === which ? { ...i, team: name } : i))));
}

describe("registry", () => {
  it("registers the check and fills PORT", async () => {
    await getAccuracyCheckById(1035);
    const e = currentEntry()!;
    expect(e).toMatchObject({ checkNo: 1035, version: 1, sportKey: "soccer", anchored: true, isAdmin: true });
    expect(PORT.masterVersion).toBe(1);
    expect(PORT.scope.kind).toBe("specific");
    expect(PORT.scope.templateName).toBe("Offensive");
    expect(PORT.stale).toBe(false);
    expect(PORT.anchored).toBe(true);
    expect(PORT.masterSaved).toBe(false);
    expect(PORT.disputesEnabled).toBe(true);
  });

  it("returns null for another learner's check and a 404", async () => {
    server.restore();
    server = installFakeServer(db, "00000000-0000-4000-8000-0000000000b2");
    expect(await getAccuracyCheckById(1035)).toBeNull();
  });

  it("after a save the second save sends expected_version N+1 and only its own change", async () => {
    await editTeam("A FC", 0);
    expect(PORT.masterVersion).toBe(2);
    expect(PORT.masterSaved).toBe(true);
    expect(currentEntry()!.version).toBe(2);
    // Page state keeps the first edit; the base of the diff is the new stored master.
    const check = (await getAccuracyCheckById(1035))!;
    expect(check.master_version).toBe(2);
    expect(PORT.masterSaved).toBe(true);
    const list = instancesFromRaw(check.xml_master);
    await propagateMasterCorrection(check.file_name_master!, serializeInstancesToJson(list.map((i, k) => (k === 1 ? { ...i, team: "B FC" } : i))));
    const [first, second] = saves();
    expect(first.body.expected_version).toBe(1);
    expect(second.body.expected_version).toBe(2);
    expect(second.body.edits.fixed).toHaveLength(1);
    expect(second.body.edits.fixed[0].teamName).toBe("B FC");
  });

  it("a failed re-fetch sets needsReload, and the next save re-fetches first then throws if that fails too", async () => {
    const check = (await getAccuracyCheckById(1035))!;
    const list = instancesFromRaw(check.xml_master);
    let failFetch = false;
    server.override((c) => (failFetch && c.url.startsWith("/api/accuracy/checks/") ? server.json(500, { error: "db" }) : null));
    // The save itself works, the re-fetch after it fails.
    const original = globalThis.fetch;
    let saved = false;
    globalThis.fetch = (async (input: any, init?: any) => {
      const r = await original(input, init);
      if (String(input).includes("masters/save")) {
        saved = true;
        failFetch = true;
      }
      return r;
    }) as typeof fetch;
    await propagateMasterCorrection(check.file_name_master!, serializeInstancesToJson(list.map((i, k) => (k === 0 ? { ...i, team: "A FC" } : i))));
    expect(saved).toBe(true);
    expect(currentEntry()!.needsReload).toBe(true);
    // Next save: the re-fetch fails again, so it throws and sends no save.
    const before = saves().length;
    await expect(
      propagateMasterCorrection(check.file_name_master!, serializeInstancesToJson(list.map((i, k) => (k === 1 ? { ...i, team: "B FC" } : i))))
    ).rejects.toThrow(/Reload the check/);
    expect(saves().length).toBe(before);
    // When the re-fetch works again the save goes through with the new version.
    failFetch = false;
    const fresh = (await getAccuracyCheckById(1035))!;
    expect(currentEntry()!.needsReload).toBe(false);
    expect(fresh.master_version).toBe(2);
  });

  it("an unchanged save does not refresh the registry", async () => {
    const check = (await getAccuracyCheckById(1035))!;
    const list = instancesFromRaw(check.xml_master);
    const gets = () => server.calls.filter((c) => c.url.startsWith("/api/accuracy/checks/")).length;
    const before = gets();
    await propagateMasterCorrection(check.file_name_master!, serializeInstancesToJson(list));
    expect(gets()).toBe(before);
    expect(PORT.masterSaved).toBe(false);
    expect(PORT.masterVersion).toBe(1);
  });

  it("loading another check resets masterSaved", async () => {
    await editTeam("A FC", 0);
    expect(PORT.masterSaved).toBe(true);
    db.tables.accuracy_results.push({ ...db.tables.accuracy_results[0], id: "r-2", check_no: 2000 });
    db.tables.accuracy_result_files.push({ result_id: "r-2", learner_json: db.tables.accuracy_result_files[0].learner_json });
    await getAccuracyCheckById(2000);
    expect(PORT.masterSaved).toBe(false);
    expect(entryByCheckNo(1035)).not.toBeNull();
    expect(entryForFile("master.json")).not.toBeNull();
  });

  it("learners get siblings 1 and no stale flag", async () => {
    server.restore();
    server = installFakeServer(db, L1);
    await getAccuracyCheckById(1035);
    expect(currentEntry()!.siblings).toEqual({ count: 1, analysts: [] });
    expect(PORT.stale).toBe(false);
  });
});
