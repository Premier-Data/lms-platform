// Sport-aware grading: markers, code scope and Aussie Rules labels. The soccer
// cases reuse the parity fixture and its expected numbers.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gradeJsonPair, instancesFromJson } from "./grade";
import { AFL_MARKER_CODES } from "../stat-catalog";

const FIX = join(__dirname, "__fixtures__");
const soccerText = readFileSync(join(FIX, "pd-819-34131-AI.json"), "utf8");
const aflText = readFileSync(join(FIX, "afl-sample-trimmed.json"), "utf8");
const expected = JSON.parse(readFileSync(join(FIX, "parity-expected.json"), "utf8")) as {
  scenarios: Record<string, { summary: Record<string, number> }>;
};

type Ev = { statTypeCode: string; statTypeName: string; relativeTime: number } & Record<string, unknown>;
const aflEvents = (JSON.parse(aflText) as { allStatistics: Ev[] }).allStatistics;
const markerSet = new Set(AFL_MARKER_CODES.map((c) => c.toLowerCase()));

function withEvents(events: Ev[]): string {
  return JSON.stringify({ ...JSON.parse(aflText), allStatistics: events });
}

describe("soccer grading with the sport flag", () => {
  it("self grade equals the sport-less dashboard numbers", () => {
    const r = gradeJsonPair(soccerText, soccerText, { sport: "soccer" });
    expect(r!.summary).toEqual(expected.scenarios.self.summary);
  });

  it("a code scope keeps only those events, on both sides", () => {
    const carries = (JSON.parse(soccerText) as { allStatistics: Ev[] }).allStatistics.filter(
      (e) => e.statTypeCode === "Carry"
    ).length;
    const r = gradeJsonPair(soccerText, soccerText, { sport: "soccer", statCodeScope: ["carry"] });
    expect(r!.summary.masterTotal).toBe(carries);
    expect(r!.summary.exact).toBe(carries);
  });
});

describe("Aussie Rules grading", () => {
  const nonMarker = aflEvents.filter((e) => !markerSet.has(e.statTypeCode.toLowerCase()));

  it("never counts markers", () => {
    expect(nonMarker.length).toBeLessThan(aflEvents.length);
    const r = gradeJsonPair(aflText, aflText, { sport: "aussie_rules" });
    expect(r!.summary.masterTotal).toBe(nonMarker.length);
    expect(r!.summary.accuracy).toBe(1);
  });

  it("a code scope excludes the other effective variants", () => {
    const wanted = aflEvents.filter((e) => e.statTypeCode === "kickeffective").length;
    const r = gradeJsonPair(aflText, aflText, { sport: "aussie_rules", statCodeScope: ["kickeffective"] });
    expect(wanted).toBeGreaterThan(0);
    expect(r!.summary.masterTotal).toBe(wanted);
  });

  it("depth variants of an event pair as an exact match", () => {
    const shallow = aflEvents.find((e) => e.statTypeCode === "shallowinside50")!;
    const master = withEvents([shallow]);
    const learner = withEvents([{ ...shallow, statTypeCode: "deepinside50", statTypeName: "Deep I50" }]);
    const r = gradeJsonPair(master, learner, { sport: "aussie_rules", tolerance: 3 });
    expect(r!.summary.exact).toBe(1);
  });

  it("tackles are not graded under a soccer label", () => {
    const r = gradeJsonPair(aflText, aflText, { sport: "aussie_rules", statCodeScope: ["TackleEffective"] });
    const names = r!.byCategory.map((c) => c.category);
    expect(names).toContain("Defence");
    expect(names).not.toContain("General Play");
    const soccer = instancesFromJson(aflText, { codeScope: ["TackleEffective"] });
    expect(soccer[0].stat).toBe("Tackles Successful");
    const afl = instancesFromJson(aflText, { sport: "aussie_rules", codeScope: ["TackleEffective"] });
    expect(afl[0].stat).toBe("Tackle Eff");
  });

  it("returns null when the scope leaves no master events", () => {
    expect(gradeJsonPair(aflText, aflText, { sport: "aussie_rules", statCodeScope: ["nosuchcode"] })).toBeNull();
    expect(gradeJsonPair(aflText, aflText, { sport: "aussie_rules", statCodeScope: ["centrebounce"] })).toBeNull();
  });
});