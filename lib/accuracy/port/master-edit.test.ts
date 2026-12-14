// @vitest-environment node
// The edit round trip through the shims and the real save handler (design section 12 a to f).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getAccuracyCheckById, instancesFromRaw, propagateMasterCorrection } from "./api/accuracyChecks";
import { serializeInstancesToJson } from "./api/serialize";
import { resetRegistry } from "./registry";
import { resetPortState } from "./port-state";
import { installFakeServer } from "../test-helpers/fake-server";
import type { FakeDb } from "../test-helpers/fake-supabase";
import { ADMIN, OFFENSIVE, RESULT, masterText, seed } from "../test-helpers/seed";

let db: FakeDb;
let server: ReturnType<typeof installFakeServer>;
beforeEach(() => {
  ({ db } = seed());
  resetRegistry();
  resetPortState();
  server = installFakeServer(db, ADMIN);
});
afterEach(() => server.restore());

const storedMaster = () => JSON.parse(db.tables.accuracy_item_masters[0].master_json).allStatistics as any[];
const accuracy = () => db.tables.accuracy_results.find((r) => r.id === RESULT)!.accuracy as number;
const saveBody = () => server.calls.find((c) => c.url === "/api/admin/accuracy/masters/save")!.body;

// uid 30 is the master event the learner coded Claimed (seed.ts sets its name back to "Save").
const CLAIMED_UID = "30";
/** The mis-coded master row (code Save, name Save) and the stat label the learner gave the same event type. */
async function miscoded() {
  const { check, master } = await open();
  const stored = storedMaster().find((e) => String(e.uid) === CLAIMED_UID);
  const learnerEvent = JSON.parse(check.xml_analyst!).allStatistics.find((e: any) => e.statTypeCode === "Claimed");
  const learner = instancesFromRaw(check.xml_analyst);
  return {
    check,
    master,
    row: master.find((i) => i.id === String(stored.uid))!,
    wanted: learner.find((i) => i.id === String(learnerEvent.uid))!.stat,
  };
}

async function open() {
  const check = (await getAccuracyCheckById(1035))!;
  const master = instancesFromRaw(check.xml_master);
  return { check, master };
}

describe("edit round trip", () => {
  it("(a) one fixed row sends one sparse fix, nothing else, and keeps every other stored event", async () => {
    const { check, master } = await open();
    const before = storedMaster();
    const target = master.find((i) => i.stat === "Saves")!;
    const edited = master.map((i) => (i.id === target.id ? { ...i, team: "Other FC" } : i));
    await propagateMasterCorrection(check.file_name_master!, serializeInstancesToJson(edited));
    const body = saveBody();
    expect(body.edits.removed).toEqual([]);
    expect(body.edits.added).toEqual([]);
    expect(body.edits.fixed).toEqual([{ uid: target.id, teamName: "Other FC" }]);
    expect(body.expected_version).toBe(1);
    expect(body.scope_codes).toEqual(OFFENSIVE);
    const after = storedMaster();
    expect(after).toHaveLength(before.length);
    for (const e of before) {
      const now = after.find((x) => String(x.uid) === String(e.uid));
      if (String(e.uid) === target.id) expect(now).toEqual({ ...e, teamName: "Other FC" });
      else expect(now).toEqual(e);
    }
  });

  it("(c) Save-coded events changed to the right stat keep their scope and carry the catalog code", async () => {
    const { check, master, row, wanted } = await miscoded();
    expect(storedMaster().find((e) => String(e.uid) === row.id).statTypeCode).toBe("Save");
    const edited = master.map((i) => (i.id === row.id ? { ...i, stat: wanted } : i));
    await propagateMasterCorrection(check.file_name_master!, serializeInstancesToJson(edited));
    const fix = saveBody().edits.fixed[0];
    expect(fix.statTypeCode).toBe("Claimed");
    expect(fix.statTypeCode).not.toBe("");
    expect(OFFENSIVE.map((c) => c.toLowerCase())).toContain(fix.statTypeCode.toLowerCase());
    expect(storedMaster().find((e) => String(e.uid) === row.id).statTypeCode).toBe("Claimed");
  });

  it("(e) a player number with no name sends an empty name and the number, never #12", async () => {
    const { check, master } = await open();
    const target = master[0];
    const edited = master.map((i) => (i.id === target.id ? { ...i, playerNumber: 12, playerRaw: "#12" } : i));
    await propagateMasterCorrection(check.file_name_master!, serializeInstancesToJson(edited));
    const fix = saveBody().edits.fixed.find((f: any) => f.uid === target.id);
    expect(fix.playerName).toBe("");
    expect(fix.playerNumber).toBe(12);
    const stored = storedMaster().find((e) => String(e.uid) === target.id);
    expect(stored.playerName).toBe("");
    expect(stored.playerNumber).toBe(12);
  });

  it("(e) a number plus a name strips the #n. prefix", async () => {
    const { check, master } = await open();
    const target = master[1];
    const edited = master.map((i) => (i.id === target.id ? { ...i, playerNumber: 7, playerRaw: "#7. Sam Lee" } : i));
    await propagateMasterCorrection(check.file_name_master!, serializeInstancesToJson(edited));
    const fix = saveBody().edits.fixed.find((f: any) => f.uid === target.id);
    expect(fix).toMatchObject({ playerName: "Sam Lee", playerNumber: 7 });
  });

  it("(f) a stat label with no catalog code throws and nothing is sent", async () => {
    const { check, master } = await open();
    const edited = master.map((i, k) => (k === 0 ? { ...i, stat: "Made Up Stat" } : i));
    expect(() => serializeInstancesToJson(edited)).toThrow(/no code/);
    expect(check.file_name_master).toBeTruthy();
    expect(server.calls.some((c) => c.url.includes("masters/save"))).toBe(false);
  });

  it("every stat label of the page catalog has a code", async () => {
    const { check, master } = await open();
    const learner = instancesFromRaw(check.xml_analyst);
    const { currentEntry } = await import("./registry");
    const entry = currentEntry()!;
    for (const stat of new Set([...master, ...learner].map((i) => i.stat.trim().toLowerCase()))) {
      expect(entry.statCatalog.has(stat), stat).toBe(true);
    }
  });

  it("fixing the stat, removing a row and adding a missed instance each change the accuracy", async () => {
    const start = accuracy();
    // Fix the stat of a mis-coded row.
    const first = await miscoded();
    await propagateMasterCorrection(first.check.file_name_master!, serializeInstancesToJson(first.master.map((i) => (i.id === first.row.id ? { ...i, stat: first.wanted } : i))));
    const afterFix = accuracy();
    expect(afterFix).toBeGreaterThan(start);

    // Remove a row the learner did not code: the missed one.
    let { check, master } = await open();
    expect(check.master_version).toBe(2);
    const learnerIds = new Set(instancesFromRaw(check.xml_analyst).map((i) => i.id));
    const victim = master.find((i) => !learnerIds.has(i.id))!;
    await propagateMasterCorrection(check.file_name_master!, serializeInstancesToJson(master.filter((i) => i.id !== victim.id)));
    expect(saveBody).toBeDefined();
    expect(accuracy()).not.toBe(afterFix);
    expect(storedMaster().some((e) => String(e.uid) === victim.id)).toBe(false);

    // Add the instance back as a new master row.
    ({ check, master } = await open());
    const added = { ...victim, id: "new-added-1" };
    await propagateMasterCorrection(check.file_name_master!, serializeInstancesToJson([...master, added]));
    expect(storedMaster().some((e) => e.uid === "new-added-1")).toBe(true);
  });

  it("a second change on the same check sends only the second change with the new version", async () => {
    const { check, master } = await open();
    await propagateMasterCorrection(check.file_name_master!, serializeInstancesToJson(master.map((i, k) => (k === 0 ? { ...i, team: "A FC" } : i))));
    const second = instancesFromRaw(serializeInstancesToJson(master.map((i, k) => (k === 0 ? { ...i, team: "A FC" } : i))));
    await propagateMasterCorrection(check.file_name_master!, serializeInstancesToJson(second.map((i, k) => (k === 1 ? { ...i, team: "B FC" } : i))));
    const saves = server.calls.filter((c) => c.url === "/api/admin/accuracy/masters/save");
    expect(saves[0].body.expected_version).toBe(1);
    expect(saves[1].body.expected_version).toBe(2);
    expect(saves[1].body.edits.fixed).toHaveLength(1);
    expect(saves[1].body.edits.fixed[0].teamName).toBe("B FC");
  });

  it("an unchanged list sends nothing destructive: the server answers unchanged", async () => {
    const { check, master } = await open();
    const res = await propagateMasterCorrection(check.file_name_master!, serializeInstancesToJson(master));
    expect(res.updated).toBe(0);
    expect(db.tables.accuracy_item_masters[0].master_json).toBe(masterText);
    expect(db.tables.accuracy_item_masters[0].version).toBe(1);
  });
});
