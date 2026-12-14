// Regression: "Round 1 - Offensive" (soccer) scored 55.6% in the LMS while the
// dashboard showed 90.9%. The two used different master files. On identical
// inputs the LMS scoped grade equals the dashboard comparer filtered to the
// template stats, so there is no comparer bug.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gradeJsonPair, instancesFromJson } from "./grade";
import { canonicaliseTeams, compareInstances } from "./xml-compare";
import { scopeToOverlapPaired } from "./overlap-window";
import { filterInstancesToStats } from "./stat-scope";
import { defaultMapStatName } from "./json-adapter";

const FIX = join(__dirname, "__fixtures__");
const read = (f: string) => readFileSync(join(FIX, f), "utf8");
const teamtrack = read("pd-834-35379-Teamtrack_session.json");
const learner = read("pd-834-35379-Training.json");
const specific = read("specific-r1-pd-goals.json");

// Offensive template codes as stored for the check (Header is not in it).
const OFFENSIVE = [
  "Goal", "Claimed", "KeeperThrowSuccessful", "ShotSaved", "Save",
  "Punch", "GoalKickSuccessful", "ShotOffTarget", "Rebound",
];

// The dashboard path: no sport, no scope, then keep the template's stats.
function dashboardFiltered(master: string, analyst: string, codes?: string[]) {
  const stats = codes?.map((c) => defaultMapStatName("", c));
  let m = instancesFromJson(master);
  let a = instancesFromJson(analyst);
  if (stats) {
    m = filterInstancesToStats(m, stats);
    a = filterInstancesToStats(a, stats);
  }
  const canon = canonicaliseTeams(m, a, 3, null);
  const s = scopeToOverlapPaired(canon.master, canon.analyst, 3, null);
  return compareInstances(s.master, s.analyst, 3, null);
}

describe("accuracy parity: R1 PD Goals AFC v SC", () => {
  it("scoped LMS result equals the dashboard comparer filtered to the template stats", () => {
    const lms = gradeJsonPair(teamtrack, learner, { sport: "soccer", statCodeScope: OFFENSIVE })!;
    const dash = dashboardFiltered(teamtrack, learner, OFFENSIVE);
    expect(lms.summary).toEqual(dash.summary);
    expect(JSON.parse(JSON.stringify(lms.byCategory))).toEqual(JSON.parse(JSON.stringify(dash.byCategory)));
  });

  it("unscoped LMS result equals the dashboard comparer", () => {
    const lms = gradeJsonPair(teamtrack, learner, { sport: "soccer" })!;
    const dash = dashboardFiltered(teamtrack, learner);
    expect(lms.summary).toEqual(dash.summary);
  });

  it("grades the Save-coded keeper events by name: 10 checked, 9 exact, 0 wrong stat, 1 missed, 0 extra (was 9/5/3/1/1, 55.6%)", () => {
    const s = gradeJsonPair(teamtrack, learner, { sport: "soccer", statCodeScope: OFFENSIVE })!.summary;
    expect(s).toMatchObject({ masterTotal: 10, exact: 9, wrongStat: 0, wrongPlayer: 0, wrongTeam: 0, missed: 1, extra: 0 });
    expect(s.accuracy).toBeCloseTo(0.9, 5);
  });
  it("a master that really codes those events as Save (name Save) still gives the old 9 checked, 5 exact, 3 wrong stat", () => {
    const parsed = JSON.parse(teamtrack) as { allStatistics: { statTypeCode: string; statTypeName: string }[] };
    for (const e of parsed.allStatistics) if (e.statTypeCode === "Save") e.statTypeName = "Save";
    const s = gradeJsonPair(JSON.stringify(parsed), learner, { sport: "soccer", statCodeScope: OFFENSIVE })!.summary;
    expect(s).toMatchObject({ masterTotal: 9, exact: 5, wrongStat: 3, wrongPlayer: 0, wrongTeam: 0, missed: 1, extra: 1 });
  });

  it("cause: the TeamTrack master codes Claims, Keeper Throw and Goal Kick events as Save", () => {
    const events = (JSON.parse(teamtrack) as { allStatistics: { statTypeCode: string; statTypeName: string }[] }).allStatistics;
    const saveNames = events.filter((e) => e.statTypeCode === "Save").map((e) => e.statTypeName);
    expect(saveNames).toEqual(["Claimed", "Keeper Throw Successful", "Save", "Goal Kick Successful", "Goal Kick Successful"]);
  });

  it("with those events recoded as the learner codes them, only the missing Rebound is left", () => {
    const parsed = JSON.parse(teamtrack) as { allStatistics: { statTypeCode: string; statTypeName: string }[] };
    const recode: Record<string, string> = {
      Claimed: "Claimed",
      "Keeper Throw Successful": "KeeperThrowSuccessful",
      "Goal Kick Successful": "GoalKickSuccessful",
    };
    for (const e of parsed.allStatistics) {
      if (e.statTypeCode === "Save" && recode[e.statTypeName]) e.statTypeCode = recode[e.statTypeName];
    }
    const s = gradeJsonPair(JSON.stringify(parsed), learner, { sport: "soccer", statCodeScope: OFFENSIVE })!.summary;
    expect(s).toMatchObject({ masterTotal: 10, exact: 9, wrongStat: 0, missed: 1, extra: 0 });
  });

  it("the dashboard's Specific master is a different file: 11 events, all stats", () => {
    const s = gradeJsonPair(specific, specific, { sport: "soccer" })!.summary;
    expect(s).toMatchObject({ masterTotal: 11, exact: 11 });
  });
});

