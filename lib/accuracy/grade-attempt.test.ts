import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gradeJsonPair } from "./compare/grade";
import { gradeAttempt, summaryColumns } from "./grade-attempt";

const FIX = join(__dirname, "compare/__fixtures__");
const read = (f: string) => readFileSync(join(FIX, f), "utf8");
const master = read("pd-834-35379-Teamtrack_session.json");
const learner = read("pd-834-35379-Training.json");
const OFFENSIVE = ["Goal", "Claimed", "KeeperThrowSuccessful", "ShotSaved", "Save", "Punch", "GoalKickSuccessful", "ShotOffTarget", "Rebound"];

describe("gradeAttempt", () => {
  it("returns the same result as gradeJsonPair and the columns the grade route used to build", () => {
    const g = gradeAttempt({
      masterJson: master,
      learnerJson: learner,
      tolerance: 3,
      masterFileName: "m.json",
      sportKey: "soccer",
      statCodes: OFFENSIVE,
    })!;
    const direct = gradeJsonPair(master, learner, { tolerance: 3, masterFileName: "m.json", sport: "soccer", statCodeScope: OFFENSIVE })!;
    expect(g.result.summary).toEqual(direct.summary);
    expect(g.columns).toMatchObject({
      master_total: 9,
      exact: 5,
      wrong_stat: 3,
      wrong_player: 0,
      wrong_team: 0,
      missed: 1,
      extra: 1,
    });
    expect(g.columns.accuracy).toBeCloseTo(5 / 9, 5);
    expect(g.columns.category_breakdown).toEqual(direct.byCategory);
    expect(g.columns.team_breakdown).toEqual(direct.byTeam);
    expect(Object.keys(g.columns).sort()).toEqual(
      [
        "accuracy", "analyst_total", "avg_time_drift", "category_breakdown", "exact", "extra",
        "master_total", "missed", "team_breakdown", "wrong_player", "wrong_stat", "wrong_team",
      ].sort()
    );
  });
  it("returns null when the scope leaves no master events", () => {
    expect(
      gradeAttempt({ masterJson: master, learnerJson: learner, tolerance: 3, masterFileName: null, sportKey: "soccer", statCodes: ["NoSuchCode"] })
    ).toBeNull();
  });
  it("maps a non-finite drift to null", () => {
    const g = gradeAttempt({ masterJson: master, learnerJson: master, tolerance: 3, masterFileName: null, sportKey: "soccer", statCodes: [] })!;
    const cols = summaryColumns({ ...g.result, summary: { ...g.result.summary, avgTimeDrift: NaN } });
    expect(cols.avg_time_drift).toBeNull();
  });
});