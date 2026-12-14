// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it } from "vitest";
import { hasXmlWindowMarker } from "./compare/grade";
import { handleMasterMerge } from "./master-stat-merge-handler";
import { planStatMerge } from "./master-stat-merge";
import { withXmlWindow } from "./master-window";
import type { FakeDb } from "./test-helpers/fake-supabase";
import { ADMIN, ITEM, L1, depsFor, seed } from "./test-helpers/seed";

const ev = (uid: number, code: string, t: number, extra: Record<string, unknown> = {}) => ({
  uid,
  statTypeCode: code,
  statTypeName: code,
  relativeTime: t,
  teamName: "Home",
  playerName: "Ann",
  playerNumber: 7,
  ...extra,
});
const report = (events: unknown[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ allStatistics: events, allParticipants: [], ...extra }, null, 2);

const current = () =>
  withXmlWindow(
    report([ev(1, "goal", 100), ev(2, "shotsaved", 200), ev(3, "goal", 300), ev(4, "shotsaved", 400)]),
    true
  );
const oldMaster = (shift = 0) =>
  report([
    ev(1, "goal", 100 + shift),
    ev(2, "shotsaved", 200 + shift),
    ev(3, "goal", 300 + shift),
    ev(4, "shotsaved", 400 + shift),
    ev(5, "touch", 150 + shift),
    ev(6, "touch", 250 + shift),
    ev(7, "carry", 350 + shift),
    ev(8, "substitute", 10),
    ev(9, "startaudit", 11),
    ev(10, "starthalf", 12),
  ]);

describe("planStatMerge", () => {
  it("ignores Own Goal and Drop Ball events of the old master (not listed, selected or added)", () => {
    const old = report([
      ev(1, "goal", 100),
      ev(2, "touch", 150),
      ev(3, "OwnGoal", 160),
      ev(4, "own-goal", 161),
      ev(5, "DropBall", 170),
      ev(6, "restart", 171),
    ]);
    const p = planStatMerge(current(), old, { sportKey: "soccer" });
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    const codes = p.types.map((t) => t.code.toLowerCase());
    expect(codes).toEqual(expect.arrayContaining(["touch"]));
    for (const c of ["owngoal", "own-goal", "dropball", "restart"]) expect(codes).not.toContain(c);
    expect(p.selected).toEqual(["touch"]);
    const forced = planStatMerge(current(), old, { sportKey: "soccer", selected: ["owngoal", "dropball", "restart", "touch"] });
    if (!forced.ok) throw new Error("plan failed");
    expect(forced.selected).toEqual(["touch"]);
    expect(JSON.stringify(forced)).not.toMatch(/OwnGoal|own-goal|DropBall|restart/);
  });
  it("pre-selects only the stat types the current master is missing and drops noise", () => {
    const p = planStatMerge(current(), oldMaster(), { sportKey: "soccer" });
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.selected.sort()).toEqual(["carry", "touch"]);
    expect(p.types.map((t) => t.code.toLowerCase())).not.toContain("substitute");
    expect(p.types.find((t) => t.code === "goal")).toMatchObject({ inCurrent: true, selected: false });
    expect(p.added.map((a) => [a.code, a.count]).sort()).toEqual([["carry", 1], ["touch", 2]]);
    expect(p.totalBefore).toBe(4);
    expect(p.totalAfter).toBe(7);
  });

  it("keeps the current events and the XML window marker", () => {
    const p = planStatMerge(current(), oldMaster(), { sportKey: "soccer" });
    if (!p.ok) throw new Error(p.error);
    expect(hasXmlWindowMarker(p.json)).toBe(true);
    const out = JSON.parse(p.json).allStatistics;
    expect(out.slice(0, 4)).toEqual(JSON.parse(current()).allStatistics);
  });

  it("current master wins on overlap: a ticked shared type adds only events that are not duplicates", () => {
    const old = report([ev(1, "goal", 100.5), ev(2, "goal", 350), ev(3, "goal", 100, { playerName: "Bob", playerNumber: 9 })]);
    const p = planStatMerge(current(), old, { sportKey: "soccer", selected: ["goal"] });
    if (!p.ok) throw new Error(p.error);
    expect(p.skippedDuplicates).toBe(1);
    expect(p.added).toEqual([{ code: "goal", name: expect.any(String), count: 2 }]);
    const events = JSON.parse(p.json).allStatistics;
    expect(events).toHaveLength(6);
    expect(new Set(events.map((e: any) => String(e.uid))).size).toBe(6);
    expect(events.slice(0, 4)).toEqual(JSON.parse(current()).allStatistics);
  });

  it("reports a timing mismatch and does not shift times by itself", () => {
    const p = planStatMerge(current(), oldMaster(-5), { sportKey: "soccer" });
    if (!p.ok) throw new Error(p.error);
    expect(p.timing).toMatchObject({ mismatch: true, suggestedOffset: 5 });
    expect(p.needsOffset).toBe(true);
    expect(p.offset).toBe(0);
    const touch = JSON.parse(p.json).allStatistics.find((e: any) => e.statTypeCode === "touch");
    expect(touch.relativeTime).toBe(145);
  });

  it("applies an offset only when the admin chooses one", () => {
    const p = planStatMerge(current(), oldMaster(-5), { sportKey: "soccer", offset: 5 });
    if (!p.ok) throw new Error(p.error);
    expect(p.needsOffset).toBe(false);
    const times = JSON.parse(p.json).allStatistics.filter((e: any) => e.statTypeCode === "touch").map((e: any) => e.relativeTime);
    expect(times).toEqual([150, 250]);
  });

  it("reports matching timing when the masters agree", () => {
    const p = planStatMerge(current(), oldMaster(), { sportKey: "soccer" });
    if (!p.ok) throw new Error(p.error);
    expect(p.timing).toMatchObject({ mismatch: false, medianOffset: 0 });
    expect(p.needsOffset).toBe(false);
  });

  it("rejects an old master with no events", () => {
    expect(planStatMerge(current(), "{}", { sportKey: "soccer" }).ok).toBe(false);
  });
});

describe("handleMasterMerge", () => {
  let db: FakeDb;
  const run = (over: Record<string, unknown> = {}, isAdmin = true) => {
    const d = depsFor(db, ADMIN);
    return handleMasterMerge({ admin: d.admin, userId: ADMIN, isAdmin }, {
      itemId: ITEM,
      mode: "preview",
      oldJson: oldMaster(),
      ...over,
    } as any);
  };
  const master = () => db.tables.accuracy_item_masters.find((m) => m.item_id === ITEM)!;
  beforeEach(() => {
    ({ db } = seed());
    master().master_json = current();
    master().file_name = "coder-api:34334:abc";
    db.tables.accuracy_items[0].fixture_uid = 32797;
  });

  it("preview writes nothing and warns about the fixture mismatch", async () => {
    const before = JSON.stringify(db.tables);
    const logStart = db.log.length;
    const r = await run();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ saved: false, fixture_mismatch: { master: 34334, item: 32797 }, current_version: 1 });
    expect(db.log.slice(logStart).filter((l) => ["insert", "update", "delete", "upsert"].includes(l.op))).toEqual([]);
    expect(JSON.stringify(db.tables)).toBe(before);
  });

  it("save writes a new version, keeps the old one and the marker", async () => {
    const r = await run({ mode: "save", expectedVersion: 1 });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ saved: true, version: 2 });
    expect(master().version).toBe(2);
    expect(master().file_name).toBe("coder-api:34334:abc");
    expect(hasXmlWindowMarker(master().master_json)).toBe(true);
    expect(JSON.parse(master().master_json).allStatistics).toHaveLength(7);
    const versions = db.tables.accuracy_master_versions.filter((v) => v.item_id === ITEM);
    expect(versions.map((v) => v.version).sort()).toEqual([1, 2]);
  });

  it("refuses to save a timing mismatch until an offset is chosen", async () => {
    const before = master().master_json;
    const r = await run({ mode: "save", expectedVersion: 1, oldJson: oldMaster(-5) });
    expect(r.status).toBe(409);
    expect(r.body.error).toBe("offset_confirmation_required");
    expect(master().master_json).toBe(before);
    const ok = await run({ mode: "save", expectedVersion: 1, oldJson: oldMaster(-5), offset: 5 });
    expect(ok.status).toBe(200);
  });

  it("refuses a stale version and non-admins", async () => {
    expect((await run({ mode: "save", expectedVersion: 7 })).status).toBe(409);
    expect((await run({}, false)).status).toBe(403);
    expect(master().version).toBe(1);
  });

  it("is not for learners", async () => {
    const d = depsFor(db, L1);
    const r = await handleMasterMerge({ admin: d.admin, userId: L1, isAdmin: false }, { itemId: ITEM, mode: "save", oldJson: oldMaster(), expectedVersion: 1 });
    expect(r.status).toBe(403);
  });
});
