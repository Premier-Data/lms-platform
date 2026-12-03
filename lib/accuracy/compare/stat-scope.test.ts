import { describe, it, expect } from "vitest";
import { filterInstancesToStats } from "./stat-scope";
import { gradeJsonPair } from "./grade";
import type { Instance } from "./xml-compare";

function inst(stat: string, id: string): Instance {
  return {
    id,
    start: 0,
    end: 0,
    mid: 0,
    team: "Home",
    playerNumber: null,
    playerRaw: "",
    stat,
    category: stat,
    code: stat,
  };
}

describe("filterInstancesToStats", () => {
  const all = [
    inst("Crosses", "1"),
    inst("Crosses Successful", "2"),
    inst("Tackles Successful", "3"),
    inst("Fouls", "4"),
  ];

  it("keeps only the listed stats", () => {
    expect(filterInstancesToStats(all, ["Fouls"]).map((i) => i.id)).toEqual(["4"]);
  });

  it("treats a bare stat and its outcome variant as the same stat", () => {
    expect(filterInstancesToStats(all, ["Crosses"]).map((i) => i.id)).toEqual(["1", "2"]);
    expect(filterInstancesToStats(all, ["crosses successful"]).map((i) => i.id)).toEqual(["1", "2"]);
  });

  it("ignores blank stat names and returns nothing for an empty list", () => {
    expect(filterInstancesToStats(all, ["", "  "])).toEqual([]);
    expect(filterInstancesToStats(all, [])).toEqual([]);
  });
});

describe("gradeJsonPair statScope", () => {
  const report = JSON.stringify({
    homeTeamName: "A",
    awayTeamName: "B",
    homeTeamUid: 1,
    awayTeamUid: 2,
    allParticipants: [],
    allStatistics: [
      { uid: 1, quarter: 1, relativeTime: 10, statTypeCode: "Carry", statTypeName: "Carry", teamName: "A", teamUid: 1 },
      { uid: 2, quarter: 1, relativeTime: 50, statTypeCode: "Carry", statTypeName: "Carry", teamName: "A", teamUid: 1 },
    ],
  });

  it("returns null when the scope removes every master event", () => {
    expect(gradeJsonPair(report, report, { statScope: ["Fouls"] })).toBeNull();
  });

  it("empty or missing scope means no filtering", () => {
    const a = gradeJsonPair(report, report);
    const b = gradeJsonPair(report, report, { statScope: [] });
    expect(a!.summary.masterTotal).toBe(2);
    expect(b!.summary).toEqual(a!.summary);
  });
});
