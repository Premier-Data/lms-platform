// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it } from "vitest";
import { loadCheck } from "./load-check";
import type { FakeDb } from "../test-helpers/fake-supabase";
import { ADMIN, ITEM, L1, L2, OFFENSIVE, depsFor, masterText, seed, viewerOf } from "../test-helpers/seed";

let db: FakeDb;
beforeEach(() => {
  ({ db } = seed());
});

const load = (user: string, checkNo = 1035) => {
  const d = depsFor(db, user);
  return loadCheck({ session: d.session, admin: d.admin, viewer: viewerOf(user), checkNo });
};

describe("loadCheck", () => {
  it("the owner gets the payload with the stored files and mapped sport and category", async () => {
    const r = await load(L1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const c = r.body.check;
    expect(r.body.viewer).toEqual({ isOwner: true, isAdmin: false });
    expect(c).toMatchObject({
      id: 1035,
      check_no: 1035,
      analyst_name: "Lee Learner",
      sport: "football",
      sport_key: "soccer",
      category: "specific_stats",
      video_url: "https://v/1",
      master_version: 1,
      current_master_version: 1,
      stale: false,
      legacy: false,
      anchored: true,
      scope: { kind: "specific", templateName: "Offensive", statCodes: OFFENSIVE },
      siblings: { count: 1, analysts: [] },
    });
    expect(c.xml_master).toBe(masterText);
    expect(c.xml_analyst).toContain("allStatistics");
  });

  it("another learner's number is 404", async () => {
    const r = await load(L2);
    expect(r).toMatchObject({ ok: false, status: 404 });
  });

  it("an admin sees any attempt with siblings and the stale flag", async () => {
    db.tables.accuracy_item_masters[0].version = 2;
    db.tables.accuracy_master_versions.push({ id: "v2", item_id: ITEM, version: 2, file_name: "m.json", master_json: masterText, source: "edit" });
    const r = await load(ADMIN);
    expect(r.ok && r.body.check.stale).toBe(true);
    expect(r.ok && r.body.check.siblings).toEqual({ count: 1, analysts: ["Lee Learner"] });
    expect(r.ok && r.body.check.xml_master).toBe(masterText);
    expect(r.ok && r.body.viewer).toEqual({ isOwner: false, isAdmin: true });
  });

  it("a learner never sees the stale flag", async () => {
    db.tables.accuracy_item_masters[0].version = 2;
    const r = await load(L1);
    expect(r.ok && r.body.check.stale).toBe(false);
  });

  it("a legacy attempt uses the current master, is flagged legacy and carries the stored score", async () => {
    db.tables.accuracy_results[0].master_version_id = null;
    db.tables.accuracy_results[0].graded_with_version = null;
    const r = await load(L1);
    expect(r.ok && r.body.check).toMatchObject({ legacy: true, stored_accuracy: db.tables.accuracy_results[0].accuracy });
  });

  it("falls back to the item's sport for a legacy attempt with no sport_id", async () => {
    db.tables.accuracy_results[0].sport_id = null;
    const r = await load(L1);
    expect(r.ok && r.body.check.sport).toBe("football");
  });

  it("a missing learner file is 409 data_unavailable", async () => {
    db.tables.accuracy_result_files = [];
    expect(await load(L1)).toMatchObject({ ok: false, status: 409, error: "data_unavailable" });
  });

  it("an attempt with a uid-less file is not anchored", async () => {
    const bare = JSON.stringify({ allStatistics: [{ relativeTime: 1, statTypeCode: "Goal", statTypeName: "Goal", teamName: "A" }] });
    db.tables.accuracy_result_files[0].learner_json = bare;
    const r = await load(L1);
    expect(r.ok && r.body.check.anchored).toBe(false);
  });

  it("a learner with a null full name still gets the same name as the viewer shim", async () => {
    db.tables.profiles = db.tables.profiles.map((p) => (p.id === L1 ? { ...p, full_name: null } : p));
    const r = await load(L1);
    expect(r.ok && r.body.check.analyst_name).toBe("lee@x.com");
  });
});
