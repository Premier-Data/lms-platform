import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { instancesFromJson } from "./compare/grade";
import { gradeJsonPair } from "./compare/grade";
import { applyMasterEdits, isAnchored, type MasterEdits } from "./master-merge";

const FIX = join(__dirname, "compare/__fixtures__");
const teamtrack = readFileSync(join(FIX, "pd-834-35379-Teamtrack_session.json"), "utf8");
const learner = readFileSync(join(FIX, "pd-834-35379-Training.json"), "utf8");
const OFFENSIVE = ["Goal", "Claimed", "KeeperThrowSuccessful", "ShotSaved", "Save", "Punch", "GoalKickSuccessful", "ShotOffTarget", "Rebound"];
const none: MasterEdits = { fixed: [], removed: [], added: [] };

type Ev = Record<string, unknown>;
const parse = (s: string) => JSON.parse(s) as { allStatistics: Ev[]; [k: string]: unknown };

describe("applyMasterEdits on a scoped master with markers, out-of-scope events and an envelope", () => {
  const stored = parse(teamtrack);
  const events = stored.allStatistics;
  const saveEvents = events.filter((e) => e.statTypeCode === "Save");
  const outOfScope = events.filter((e) => !OFFENSIVE.map((c) => c.toLowerCase()).includes(String(e.statTypeCode).toLowerCase()));

  it("returns the stored text byte for byte when nothing changes", () => {
    const r = applyMasterEdits(teamtrack, none, OFFENSIVE, "soccer");
    expect(r).toEqual({ ok: true, json: teamtrack, changed: false });
  });

  it("keeps out-of-scope events, markers and the envelope identical", () => {
    const target = saveEvents.find((e) => e.statTypeName === "Claimed")!;
    const r = applyMasterEdits(
      teamtrack,
      { ...none, fixed: [{ uid: String(target.uid), statTypeCode: "Claimed", statTypeName: "Claimed" }] },
      OFFENSIVE,
      "soccer"
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const out = parse(r.json);
    expect(out.allParticipants).toEqual(stored.allParticipants);
    for (const k of Object.keys(stored)) if (k !== "allStatistics") expect(out[k]).toEqual(stored[k]);
    for (const e of outOfScope) {
      const same = out.allStatistics.find((x) => String(x.uid) === String(e.uid));
      expect(same).toEqual(e);
    }
    expect(out.allStatistics).toHaveLength(events.length);
  });

  it("changes only the whitelisted keys of a fixed event and keeps types and extra keys", () => {
    const target = { ...saveEvents[0], uid: 987654, extraKey: { a: 1 }, playerUid: 55, quarter: 3 };
    const text = JSON.stringify({ ...stored, allStatistics: [...events, target] });
    const r = applyMasterEdits(
      text,
      { ...none, fixed: [{ uid: "987654", teamName: "Other FC", relativeTime: 12.5, playerNumber: null }] },
      OFFENSIVE,
      "soccer"
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const fixed = parse(r.json).allStatistics.find((e) => e.uid === 987654)!;
    expect(fixed).toEqual({ ...target, teamName: "Other FC", relativeTime: 12.5, playerNumber: null });
    expect(typeof fixed.uid).toBe("number");
  });

  it("recodes the Save events and the score changes the way the dashboard fix does", () => {
    const recode: Record<string, [string, string]> = {
      Claimed: ["Claimed", "Claimed"],
      "Keeper Throw Successful": ["KeeperThrowSuccessful", "Keeper Throw Successful"],
      "Goal Kick Successful": ["GoalKickSuccessful", "Goal Kick Successful"],
    };
    const fixed = saveEvents
      .filter((e) => recode[String(e.statTypeName)])
      .map((e) => ({ uid: String(e.uid), statTypeCode: recode[String(e.statTypeName)][0], statTypeName: recode[String(e.statTypeName)][1] }));
    const r = applyMasterEdits(teamtrack, { ...none, fixed }, OFFENSIVE, "soccer");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const s = gradeJsonPair(r.json, learner, { sport: "soccer", statCodeScope: OFFENSIVE })!.summary;
    expect(s).toMatchObject({ masterTotal: 10, exact: 9, wrongStat: 0, missed: 1, extra: 0 });
  });

  it("removes and adds events", () => {
    const victim = saveEvents.find((e) => e.statTypeName === "Save")!;
    const r = applyMasterEdits(
      teamtrack,
      {
        fixed: [],
        removed: [String(victim.uid)],
        added: [{ uid: "new-1", statTypeCode: "Rebound", statTypeName: "Rebound", relativeTime: 1000, playerName: "Sam", teamName: "PD Goals AFC" }],
      },
      OFFENSIVE,
      "soccer"
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const out = parse(r.json).allStatistics;
    expect(out.some((e) => e.uid === victim.uid)).toBe(false);
    expect(out[out.length - 1].uid).toBe("new-1");
  });

  it("rejects a missing target and an out-of-scope target", () => {
    expect(applyMasterEdits(teamtrack, { ...none, removed: ["nope"] }, OFFENSIVE, "soccer")).toMatchObject({ ok: false, status: 422, error: "edit_target_missing" });
    const marker = events.find((e) => e.statTypeCode === "Substitute")!;
    expect(applyMasterEdits(teamtrack, { ...none, removed: [String(marker.uid)] }, OFFENSIVE, "soccer")).toMatchObject({ ok: false, error: "edit_out_of_scope" });
    const target = saveEvents[0];
    expect(
      applyMasterEdits(teamtrack, { ...none, fixed: [{ uid: String(target.uid), statTypeCode: "Header" }] }, OFFENSIVE, "soccer")
    ).toMatchObject({ ok: false, status: 422, error: "edit_out_of_scope" });
    expect(
      applyMasterEdits(
        teamtrack,
        { ...none, added: [{ uid: "x", statTypeCode: "Header", statTypeName: "Header", relativeTime: 1 }] },
        OFFENSIVE,
        "soccer"
      )
    ).toMatchObject({ ok: false, error: "edit_out_of_scope" });
  });

  it("rejects an added uid that already exists", () => {
    const uid = String(saveEvents[0].uid);
    expect(
      applyMasterEdits(teamtrack, { ...none, added: [{ uid, statTypeCode: "Goal", statTypeName: "Goal", relativeTime: 1 }] }, OFFENSIVE, "soccer")
    ).toMatchObject({ ok: false, error: "edit_uid_exists" });
  });

  it("rejects a player name with the #n. prefix, including a bare #12", () => {
    const uid = String(saveEvents[0].uid);
    for (const name of ["#12. Sam", "#12", "# 7. X"]) {
      expect(applyMasterEdits(teamtrack, { ...none, fixed: [{ uid, playerName: name }] }, OFFENSIVE, "soccer")).toMatchObject({
        ok: false,
        status: 400,
        error: "invalid_edit",
      });
    }
  });

  it("stores player number 12 with an empty name", () => {
    const uid = String(saveEvents[0].uid);
    const r = applyMasterEdits(teamtrack, { ...none, fixed: [{ uid, playerName: "", playerNumber: 12 }] }, OFFENSIVE, "soccer");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const e = parse(r.json).allStatistics.find((x) => String(x.uid) === uid)!;
    expect(e.playerName).toBe("");
    expect(e.playerNumber).toBe(12);
  });

  it("refuses a result with no gradeable events", () => {
    const only = JSON.stringify({ allStatistics: [{ uid: 1, relativeTime: 1, statTypeCode: "Goal", statTypeName: "Goal", teamName: "A" }] });
    expect(applyMasterEdits(only, { ...none, removed: ["1"] }, [], "soccer")).toMatchObject({ ok: false, status: 400 });
  });

  it("the merged master still parses to instances", () => {
    const r = applyMasterEdits(teamtrack, none, OFFENSIVE, "soccer");
    expect(r.ok && instancesFromJson(r.json, { sport: "soccer" }).length).toBeGreaterThan(0);
  });
});

describe("isAnchored", () => {
  it("needs a unique uid on every event", () => {
    expect(isAnchored(JSON.stringify({ allStatistics: [{ uid: 1 }, { uid: "2" }] }))).toBe(true);
    expect(isAnchored(JSON.stringify({ allStatistics: [{ uid: 1 }, { uid: "1" }] }))).toBe(false);
    expect(isAnchored(JSON.stringify({ allStatistics: [{ uid: 1 }, {}] }))).toBe(false);
    expect(isAnchored("nope")).toBe(false);
    expect(isAnchored(null)).toBe(false);
  });
});