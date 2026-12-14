import { describe, expect, it } from "vitest";
import { gradeJsonPair } from "../compare/grade";
import { parseMasterJson } from "../master-json";
import { fixtureUidFromFileName } from "./file-name";
import { coderToExportJson } from "./to-export";
import type { CoderEvent } from "./types";

const fixture = { uid: 35380, homeTeam: "Home FC", awayTeam: "Away FC" };

const ev = (over: Partial<CoderEvent>): CoderEvent => ({
  id: "x",
  half: 1,
  clock: 100,
  eventId: "pass",
  label: "Pass",
  team: "home",
  playerNumber: 7,
  playerName: "Sam Seven",
  outcome: null,
  x: 10,
  y: 20,
  zone: null,
  ...over,
});

const convert = (events: CoderEvent[]) => coderToExportJson({ fixture, sessionId: "sess-1", events });
type Row = { relativeTime: number; quarter: number; statTypeCode: string; teamUid: number; playerUid: number };
const rows = (json: string) => (JSON.parse(json) as { allStatistics: Row[] }).allStatistics;

describe("coderToExportJson", () => {
  it("shifts times 5 s earlier (never below 0) and keeps half as quarter", () => {
    const r = convert([ev({ clock: 102.4 }), ev({ clock: 3 }), ev({ clock: 5000, half: 2, team: "away", playerNumber: 9 })]);
    if (!r.ok) throw new Error(r.message);
    expect(rows(r.json).map((x) => [x.quarter, x.relativeTime])).toEqual([
      [1, 97],
      [1, 0],
      [2, 4995],
    ]);
    expect(rows(r.json)[2]).toMatchObject({ teamUid: 2, playerUid: 2009 });
    expect(r.info.periods).toEqual([
      { period: 1, events: 2, offset: 0 },
      { period: 2, events: 1, offset: 0 },
    ]);
  });

  it("adds no offset when the clock is continuous across halves", () => {
    const r = convert([ev({ clock: 3489 }), ev({ clock: 4382, half: 2 })]);
    if (!r.ok) throw new Error(r.message);
    expect(r.info.periods.map((p) => p.offset)).toEqual([0, 0]);
    expect(rows(r.json).map((x) => x.relativeTime)).toEqual([3484, 4377]);
  });

  it("adds the previous period's end when a later period restarts its clock", () => {
    const r = convert([
      ev({ clock: 10 }),
      ev({ clock: 2700 }),
      ev({ clock: 5, half: 2 }),
      ev({ clock: 40, half: 2 }),
    ]);
    if (!r.ok) throw new Error(r.message);
    expect(r.info.periods.map((p) => p.offset)).toEqual([0, 2700]);
    expect(rows(r.json).map((x) => x.relativeTime)).toEqual([5, 2695, 2700, 2735]);
  });

  it("skips ignored events and counts unknown-team events", () => {
    const r = convert([
      ev({}),
      ev({ eventId: "substitute", label: "Substitute" }),
      ev({ eventId: "start-half", label: "Start" }),
      ev({ team: "unknown" }),
    ]);
    if (!r.ok) throw new Error(r.message);
    expect(r.info.events).toBe(1);
    expect(r.info.skippedUnknownTeam).toBe(1);
  });

  it("ignores own goal and restart / drop ball events without failing", () => {
    const r = convert([
      ev({}),
      ev({ eventId: "own-goal", label: "Own Goal", outcome: null }),
      ev({ eventId: "restart", label: "Restart", outcome: "Drop Ball" }),
      ev({ eventId: "restart", label: "Restart", outcome: null }),
    ]);
    if (!r.ok) throw new Error(r.message);
    expect(r.info.events).toBe(1);
    expect(Object.keys(r.info.byCode)).toEqual(["Pass"]);
    expect(r.info.skippedUnknownTeam).toBe(0);
  });
  it("maps the fixture 32797 Coder combinations by label where the outcome is ambiguous", () => {
    const cases: [string, string, string | null, string, string][] = [
      ["pass", "Short Pass Successful", "Successful", "ShortPassEffective", "Pass"],
      ["pass", "Short Pass Unsuccessful", "Unsuccessful", "ShortPassIneffective", "Pass"],
      ["pass", "Long Pass Successful", "Successful", "ShortPassEffective", "Long Pass Successful"],
      ["pass", "Long Pass Unsuccessful", "Unsuccessful", "ShortPassIneffective", "Long Pass Unsuccessful"],
      ["through-ball", "Through Ball Successful", "Successful", "ThroughBallEffective", "Through Ball"],
      ["through-ball", "Through Ball Unsuccessful", "Unsuccessful", "ThroughBallIneffective", "Through Ball"],
      ["cross", "Cross Successful", "Successful", "CrossEffective", "Cross"],
      ["cross", "Cross Unsuccesful", "Unsuccessful", "CrossIneffective", "Cross"],
      ["shot", "Shot Saved", "On Target", "ShotSaved", "Shot"],
      ["shot", "Shot Off Target", "Off Target", "ShotOffTarget", "Shot"],
      ["shot", "Shot Blocked", "Off Target", "ShotOffTarget", "Shot"],
      // Fixture 34334 style (no label entry): same codes as the Teamtrack master.
      ["pass", "Pass", "Long Successful", "ShortPassEffective", "Long Pass Successful"],
      ["pass", "Pass", "Long Unsuccessful", "ShortPassIneffective", "Long Pass Unsuccessful"],
      ["shot", "Shot", "Blocked", "ShotOffTarget", "Shot"],
      ["keeper", "Save", null, "Save", "Save"],
      ["keeper", "Claimed", null, "Claimed", "Claimed"],
      ["keeper", "Keeper Throw Successful", null, "KeeperThrowSuccessful", "Keeper Throw Successful"],
      ["keeper", "Goal Kick Successful", null, "GoalKickSuccessful", "Goal Kick Successful"],
      ["kick-off", "Kick Off", null, "KickOff", "Kick Off"],
      ["corner", "Corner", null, "Corner", "Corner"],
      ["rebound", "Rebound", null, "rebound", "Rebound"],
      ["catch", "Catch", null, "catch", "Catch"],
      ["punch", "Punch", null, "punch", "Punch"],
      ["goalkickunsuccessful", "Goal Kick Unsuccessful", null, "goalkickunsuccessful", "Goal Kick Unsuccessful"],
      ["freekickshot", "Free Kick Shot", null, "freekickshot", "Free Kick Shot"],
      ["penalty", "Penalty", null, "Penalty", "Penalty"],
    ];
    const r = convert(cases.map(([eventId, label, outcome]) => ev({ eventId, label, outcome })));
    if (!r.ok) throw new Error(r.message);
    const out = (JSON.parse(r.json) as { allStatistics: { statTypeCode: string; statTypeName: string }[] }).allStatistics;
    expect(out.map((x) => [x.statTypeCode, x.statTypeName])).toEqual(cases.map((c) => [c[3], c[4]]));
  });
  it("keeper events grade as distinct stats, exact against analyst Claimed / KeeperThrowSuccessful / GoalKickSuccessful", () => {
    const keeper = ["Save", "Claimed", "Keeper Throw Successful", "Goal Kick Successful"];
    const r = convert(keeper.map((label, i) => ev({ id: `k${i}`, eventId: "keeper", label, outcome: null, clock: 100 + i * 30, playerNumber: 1 })));
    if (!r.ok) throw new Error(r.message);
    const master = JSON.parse(r.json) as { allStatistics: Record<string, unknown>[] };
    const analystCodes = ["Save", "Claimed", "KeeperThrowSuccessful", "GoalKickSuccessful"];
    const analyst = JSON.stringify({
      ...master,
      allStatistics: master.allStatistics.map((e, i) => ({ ...e, statTypeCode: analystCodes[i], statTypeName: keeper[i] })),
    });
    const g = gradeJsonPair(r.json, analyst, { tolerance: 3, sport: "soccer" });
    expect(g).not.toBeNull();
    expect(g!.rows.map((x) => [x.status, x.master?.stat])).toEqual([
      ["exact", "Saves"],
      ["exact", "Claims"],
      ["exact", "Keeper Throws Successful"],
      ["exact", "Goal Kicks Successful"],
    ]);
  });
  it("names an unknown combination with its own label", () => {
    const r = convert([
      ev({ eventId: "pass", label: "Medium Pass Successful", outcome: "Successful" }),
      ev({ eventId: "pass", label: "Short Pass Successful", outcome: "Successful" }),
    ]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("Medium Pass Successful / Successful (x1)");
  });  it("maps a header shot to two rows and counts by stat code", () => {
    const r = convert([ev({ eventId: "header-shot", outcome: "Saved", label: "Header Shot" })]);
    if (!r.ok) throw new Error(r.message);
    expect(r.info.byCode).toEqual({ Header: 1, ShotSaved: 1 });
  });

  it("fails naming an unknown stat combination", () => {
    const r = convert([ev({ eventId: "wombat", label: "Wombat Kick", outcome: "Lost" }), ev({})]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.message).toContain("Wombat Kick / Lost (x1)");
  });

  it("produces a report parseMasterJson accepts, with the XML window marker on", () => {
    const r = convert([ev({}), ev({ eventId: "tackle", outcome: "Successful", label: "Tackle", clock: 130 })]);
    if (!r.ok) throw new Error(r.message);
    const parsed = parseMasterJson(r.json, "soccer", { xmlWindow: true });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.eventCount).toBe(2);
    expect(parsed.json).toContain("__lms_xml_window");
    expect(parsed.statsFound.map((s) => s.code)).toEqual(["Pass", "TackleEffective"]);
    const report = JSON.parse(r.json);
    expect(report.homeTeamName).toBe("Home FC");
    expect(report.allParticipants).toHaveLength(1);
  });
});

describe("fixtureUidFromFileName", () => {
  it("reads the uid from a coder-api master file name only", () => {
    expect(fixtureUidFromFileName("coder-api:35380:abc-123")).toBe(35380);
    expect(fixtureUidFromFileName("api:abc")).toBeNull();
    expect(fixtureUidFromFileName("coder-api:0:abc")).toBeNull();
    expect(fixtureUidFromFileName(null)).toBeNull();
  });
});
