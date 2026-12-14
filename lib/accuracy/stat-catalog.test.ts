import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { defaultMapStatName } from "./compare/json-adapter";
import {
  AFL_MARKER_CODES,
  AFL_STATS,
  SOCCER_MARKER_CODES,
  SOCCER_STATS,
  aflGradeLabel,
  canonicalCode,
  catalogFor,
  groupFor,
  isMarkerCode,
} from "./stat-catalog";
import { extractStats } from "./master-json";

const FIX = join(__dirname, "compare", "__fixtures__");
const read = (f: string) => readFileSync(join(FIX, f), "utf8");
const codesIn = (text: string) =>
  new Set((JSON.parse(text) as { allStatistics: { statTypeCode: string }[] }).allStatistics.map((e) => e.statTypeCode));

describe("Aussie Rules stat list", () => {
  it("has 56 unique codes and no marker", () => {
    expect(AFL_STATS).toHaveLength(56);
    const lower = AFL_STATS.map((s) => s.code.toLowerCase());
    expect(new Set(lower).size).toBe(56);
    for (const m of AFL_MARKER_CODES) expect(lower).not.toContain(m.toLowerCase());
    expect(AFL_MARKER_CODES).toHaveLength(15);
  });

  it("covers every code of the sample export", () => {
    const known = new Set([...AFL_STATS.map((s) => s.code), ...AFL_MARKER_CODES].map((c) => c.toLowerCase()));
    for (const c of codesIn(read("afl-sample-trimmed.json"))) expect(known.has(c.toLowerCase())).toBe(true);
  });

  it("names come from the sample's most common statTypeName", () => {
    const by = (code: string) => AFL_STATS.find((s) => s.code === code)!.name;
    expect(by("kick")).toBe("Effective Kick");
    expect(by("handball")).toBe("Effective Handball");
    expect(by("inside50")).toBe("Shallow I50");
    expect(by("Goal")).toBe("Shot");
  });

  it("extractStats on the sample leaves markers out and returns all 56", () => {
    const found = extractStats(read("afl-sample-trimmed.json"), "aussie_rules");
    expect(found).toHaveLength(56);
    for (const f of found) expect(isMarkerCode("aussie_rules", f.code)).toBe(false);
    expect(found.find((f) => f.code === "Goal")!.name).toBe("Shot");
  });
});

describe("Soccer stat list", () => {
  it("uses the dashboard names and groups", () => {
    expect(SOCCER_STATS.length).toBeGreaterThan(40);
    for (const s of SOCCER_STATS) expect(s.name).toBe(defaultMapStatName("", s.code));
    expect(SOCCER_STATS.find((s) => s.code === "Carry")).toMatchObject({ name: "Carries", group: "Passing" });
    expect(new Set(SOCCER_STATS.map((s) => s.group))).toEqual(
      new Set(["Passing", "General Play", "Event", "Goal Keeper", "Shots", "Other"])
    );
  });

  it("lists ground and aerial duels under Other", () => {
    for (const code of ["GroundDuelWin", "GroundDuelLoss", "AerialWin", "AerialLoss"]) {
      expect(SOCCER_STATS.find((s) => s.code === code)!.group).toBe("Other");
      expect(groupFor("soccer", code)).toBe("Other");
    }
    expect(groupFor("soccer", "Foul")).toBe("General Play");
  });
  it("covers the soccer fixture except the unmapped generic 'shot'", () => {
    const known = new Set([...SOCCER_STATS.map((s) => s.code), ...SOCCER_MARKER_CODES].map((c) => c.toLowerCase()));
    const missing = [...codesIn(read("pd-819-34131-AI.json"))].filter((c) => !known.has(c.toLowerCase()));
    expect(missing).toEqual(["shot"]);
  });

  it("extractStats on the fixture returns catalog names and keeps unknown codes", () => {
    const found = extractStats(read("pd-819-34131-AI.json"), "soccer");
    expect(found.find((f) => f.code === "Carry")!.name).toBe("Carries");
    expect(found.some((f) => f.code === "shot")).toBe(true);
    expect(found.some((f) => isMarkerCode("soccer", f.code))).toBe(false);
  });
});

describe("per-sport resolution", () => {
  it("shared codes resolve per sport", () => {
    for (const code of ["Goal", "Block", "Clearance", "TackleEffective", "TackleIneffective"]) {
      const afl = catalogFor("aussie_rules").find((s) => s.code === code)!;
      const soccer = catalogFor("soccer").find((s) => s.code === code)!;
      expect(afl).toBeDefined();
      expect(soccer).toBeDefined();
      expect(afl.name).not.toBe(soccer.name);
    }
  });

  it("canonicalCode, markers and groups", () => {
    expect(canonicalCode("aussie_rules", "KICKEFFECTIVE")).toBe("kickeffective");
    expect(canonicalCode("soccer", "kickeffective")).toBeNull();
    expect(isMarkerCode("aussie_rules", "CentreBounce")).toBe(true);
    expect(isMarkerCode("soccer", "CentreBounce")).toBe(false);
    expect(groupFor("aussie_rules", "Goal")).toBe("Scoring");
    expect(groupFor("soccer", "Goal")).toBe("Shots");
    expect(groupFor("aussie_rules", "unknowncode")).toBe("Other");
    expect(catalogFor("netball")).toEqual([]);
  });

  it("aflGradeLabel gives collapsible depth labels", () => {
    expect(aflGradeLabel("markinside50shallow", "x")).toBe("Marks i50 - Shallow");
    expect(aflGradeLabel("rebound50", "x")).toBe("Rebound 50s - Shallow");
    expect(aflGradeLabel("shallowinside50", "x")).toBe("Shallow I50");
    expect(aflGradeLabel("somethingnew", "New Thing")).toBe("New Thing");
  });
});