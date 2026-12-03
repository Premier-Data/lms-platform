// Parity: the LMS grading returns the same numbers as the dashboard modules.
// parity-expected.json was produced once by running the dashboard's own
// lib/comparison modules (read-only) on these exact scenarios.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { gradeJsonPair } from "./grade";

const FIX = join(__dirname, "__fixtures__");
const masterText = readFileSync(join(FIX, "pd-819-34131-AI.json"), "utf8");
const master = JSON.parse(masterText) as {
  homeTeamName: string;
  awayTeamName: string;
  allStatistics: Record<string, any>[]; // eslint-disable-line @typescript-eslint/no-explicit-any
};
const expected = JSON.parse(
  readFileSync(join(FIX, "parity-expected.json"), "utf8")
) as {
  scenarios: Record<
    string,
    {
      tolerance: number;
      masterFileName?: string;
      statScope?: string[];
      summary: Record<string, number>;
      byCategory: unknown[];
    }
  >;
};

// Same edit rules as the generator: removed, shifted, relabelled,
// team-flipped and player-changed events.
function editedCopy(): string {
  const ev = master.allStatistics;
  const out: Record<string, any>[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  ev.forEach((e, i) => {
    if (i % 7 === 0) return;
    const c = { ...e };
    if (i % 11 === 0) c.relativeTime = e.relativeTime + 2;
    if (i % 19 === 0) c.relativeTime = e.relativeTime + 30;
    if (i % 13 === 0) {
      const o = ev[(i + 1) % ev.length];
      c.statTypeCode = o.statTypeCode;
      c.statTypeName = o.statTypeName;
    }
    if (i % 17 === 0 && c.teamUid != null) {
      c.teamUid = c.teamUid === 1 ? 2 : 1;
      c.teamName = c.teamUid === 1 ? master.homeTeamName : master.awayTeamName;
    }
    if (i % 23 === 0 && c.playerNumber != null) c.playerNumber += 1;
    out.push(c);
  });
  return JSON.stringify({ ...master, allStatistics: out });
}

const edited = editedCopy();

function run(name: string) {
  const s = expected.scenarios[name];
  const learner = name === "self" ? masterText : edited;
  const r = gradeJsonPair(masterText, learner, {
    tolerance: s.tolerance,
    masterFileName: s.masterFileName,
    statScope: s.statScope,
  });
  expect(r).not.toBeNull();
  return { s, r: r! };
}

describe("parity with dashboard comparison", () => {
  for (const name of [
    "self",
    "edited",
    "edited_tol5",
    "edited_named",
    "edited_scoped",
  ]) {
    it(`${name}: summary and byCategory equal the dashboard numbers`, () => {
      const { s, r } = run(name);
      expect(r.summary).toEqual(s.summary);
      expect(JSON.parse(JSON.stringify(r.byCategory))).toEqual(s.byCategory);
    });
  }

  it("fixture against itself is 100% accurate", () => {
    const { r } = run("self");
    expect(r.summary.accuracy).toBe(1);
    expect(r.summary.exact).toBe(r.summary.masterTotal);
  });

  it("defaults tolerance to 3", () => {
    const a = gradeJsonPair(masterText, edited);
    const b = gradeJsonPair(masterText, edited, { tolerance: 3 });
    expect(a!.summary).toEqual(b!.summary);
  });

  it("returns null for an empty or non-JSON master", () => {
    expect(gradeJsonPair("", masterText)).toBeNull();
    expect(gradeJsonPair("<xml/>", masterText)).toBeNull();
    expect(gradeJsonPair("{not json", masterText)).toBeNull();
    expect(gradeJsonPair('{"allStatistics":[]}', masterText)).toBeNull();
  });

  it("an empty learner file grades as all missed", () => {
    const r = gradeJsonPair(masterText, "");
    expect(r!.summary.exact).toBe(0);
    expect(r!.summary.accuracy).toBe(0);
  });
});
