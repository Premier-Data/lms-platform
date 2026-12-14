import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gradeJsonPair } from "../compare/grade";
import { isAnchored } from "../master-merge";
import { parseMasterJson } from "../master-json";
import { sessionToExportJson } from "./to-export";
import type { ApiSession } from "./types";

const FIX = join(__dirname, "..", "compare", "__fixtures__");
const read = (f: string) => readFileSync(join(FIX, f), "utf8").replace(/^\uFEFF/, "");
// The old coding-tool export codes blocked shots ShotBlocked; Coder masters follow the Teamtrack JSON (ShotOffTarget).
const exportText = read("pd-815-32797-export.json").replace(/"statTypeCode": "ShotBlocked"/g, '"statTypeCode": "ShotOffTarget"');
const fixture = (): ApiSession => JSON.parse(read("pd-815-32797-api-session.json"));

function convert(s: ApiSession) {
  const r = sessionToExportJson(s);
  if (!r.ok) throw new Error(r.message);
  return r;
}

describe("sessionToExportJson", () => {
  it("fixtures are whole", () => {
    expect(fixture().events).toHaveLength(775);
    expect(JSON.parse(exportText).allStatistics).toHaveLength(812);
  });

  it("converts the pd-815-32797 session", () => {
    const r = convert(fixture());
    expect(r.stats.events).toBe(777);
  });

  it("per-code counts equal the export's, without Substitute and half markers", () => {
    const r = convert(fixture());
    const expected: Record<string, number> = {};
    for (const e of JSON.parse(exportText).allStatistics as { statTypeCode: string }[]) {
      if (["Substitute", "StartHalf", "EndHalf"].includes(e.statTypeCode)) continue;
      expected[e.statTypeCode] = (expected[e.statTypeCode] ?? 0) + 1;
    }
    expect(Object.values(expected).reduce((a, b) => a + b, 0)).toBe(777);
    expect(r.stats.byCode).toEqual(expected);
  });

  it("grades against the exported JSON at ~100%", () => {
    const r = convert(fixture());
    const g = gradeJsonPair(exportText, r.json, { sport: "soccer" })!;
    expect(g).not.toBeNull();
    expect(g.summary.accuracy).toBe(1);
    expect(g.summary.exact).toBeGreaterThanOrEqual(g.summary.masterTotal * 0.99);
  });

  it("the same session as master and learner is 100%", () => {
    const r = convert(fixture());
    const g = gradeJsonPair(r.json, r.json, { sport: "soccer" })!;
    expect(g.summary.accuracy).toBe(1);
    expect(g.summary.exact).toBe(g.summary.masterTotal);
  });

  it("fails and names every unknown combination", () => {
    const s = fixture();
    s.events[3] = { ...s.events[3], eventId: "wombat-kick", eventLabel: "Wombat Kick", outcome: undefined };
    const one = sessionToExportJson(s);
    expect(one.ok).toBe(false);
    if (!one.ok) expect(one.message).toContain("Wombat Kick");

    s.events[4] = { ...s.events[4], eventId: "shot", eventLabel: "Shot", outcome: "Teleported" };
    s.events[5] = { ...s.events[5], eventId: "shot", eventLabel: "Shot", outcome: "Teleported" };
    const two = sessionToExportJson(s);
    expect(two.ok).toBe(false);
    if (!two.ok) {
      expect(two.message).toContain("Wombat Kick");
      expect(two.message).toContain("Shot / Teleported (x2)");
      expect(two.missing).toHaveLength(2);
    }
  });

  it("output is anchored and parses as a master", () => {
    const r = convert(fixture());
    expect(isAnchored(r.json)).toBe(true);
    expect(parseMasterJson(r.json, "soccer").ok).toBe(true);
  });
});


