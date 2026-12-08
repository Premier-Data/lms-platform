// @vitest-environment node
// Parity with reporting-dashboard check 1063: SportsCode XML master "Specific - R2 PD Defence AFC v
// PD Defence SC", analyst "Loc Do - RD2 Defense.json". LMS check 12 stores the same master as the
// dashboard's JSON download of that XML: relativeTime = <start>, no end. The dashboard grades the XML
// at codeTime(stat, start, start + 10). The LMS does the same only for a master carrying the
// "master from SportsCode XML (10s window)" marker; every other JSON stays at start = end.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gradeJsonPair, hasXmlWindowMarker, instancesFromJson, XML_WINDOW_KEY, XML_WINDOW_SECONDS } from "./grade";
import { windowSecondsFor } from "./window-lengths";
import { jsonEventsToInstances, playerNumberMapFromReport } from "./json-adapter";
import { withXmlWindow } from "../master-window";

const FIX = join(__dirname, "__fixtures__");
const read = (f: string) => readFileSync(join(FIX, f), "utf8").replace(/^\uFEFF/, "");
const stored = read("lms12-master.json");
// Check 12 after an admin ticks "Master from SportsCode XML (10s window)".
const master = withXmlWindow(stored, true);
const goals = read("specific-r1-pd-goals.json");
const analyst = read("dash1063-analyst.json");
const feed = read("pd-834-35379-Training.json");
const NAME = "Specific - R2 PD Defence AFC v PD Defence SC";

describe("accuracy parity: LMS check 12 = dashboard check 1063", () => {
  it("every dashboard XML window is start..start + 10 (the zero-length one is a hand-added Intercept)", () => {
    const xml = read("dash1063-master.xml");
    const lens = [...xml.matchAll(/<start>([\d.]+)<\/start>\s*<end>([\d.]+)<\/end>/g)].map(
      (m) => Math.round((Number(m[2]) - Number(m[1])) * 1000) / 1000
    );
    expect(lens.filter((l) => l === XML_WINDOW_SECONDS)).toHaveLength(143);
    expect(lens.filter((l) => l !== XML_WINDOW_SECONDS)).toEqual([0]);
  });

  it("the marker is explicit: off by default, on only after it is set", () => {
    expect(hasXmlWindowMarker(stored)).toBe(false);
    expect(hasXmlWindowMarker(master)).toBe(true);
    expect(JSON.parse(master)[XML_WINDOW_KEY]).toBe(true);
    expect(hasXmlWindowMarker(withXmlWindow(master, false))).toBe(false);
    expect(JSON.parse(withXmlWindow(master, false))).toEqual(JSON.parse(stored));
    expect(hasXmlWindowMarker(analyst)).toBe(false);
    expect(hasXmlWindowMarker(feed)).toBe(false);
  });
  it("reproduces the dashboard counts with the marker ON: All 146, Exact 140, 1/1/1/1/2, 97.22%", () => {
    const s = gradeJsonPair(master, analyst, { masterFileName: NAME, sport: "football" })!.summary;
    expect(s).toMatchObject({
      masterTotal: 144,
      analystTotal: 145,
      exact: 140,
      wrongStat: 1,
      wrongPlayer: 1,
      wrongTeam: 1,
      missed: 1,
      extra: 2,
    });
    expect(s.exact + s.wrongStat + s.wrongPlayer + s.wrongTeam + s.missed + s.extra).toBe(146);
    expect(s.accuracy).toBeCloseTo(0.9722, 4);
  });

  it("with the marker OFF check 12 keeps start = end (today's behaviour, 6 exact)", () => {
    const s = gradeJsonPair(stored, analyst, { masterFileName: NAME, sport: "football" })!.summary;
    expect(s.exact).toBe(6);
    expect(s.missed).toBe(103);
    expect(s.extra).toBe(102);
  });

  it("a marked master gets the window; unmarked masters and feeds keep start = end", () => {
    const m = instancesFromJson(master, { sport: "football" });
    expect(m.length).toBeGreaterThan(0);
    for (const i of m) expect(i.end).toBe(i.start + windowSecondsFor(i.stat, i.id));
    // The hand-added Intercept (GUID uid, start = end = 327 in the XML) gets 0 s, as in the XML.
    expect(m.find((i) => i.id === "32683096-4e1a-408d-b438-e71b1d026a93")).toMatchObject({ start: 327, end: 327, mid: 327 });
    expect(m.filter((i) => i.end === i.start + XML_WINDOW_SECONDS)).toHaveLength(m.length - 1);
    // A stat with no fixed offset sits at the window midpoint, start + 5.
    const aerial = m.find((i) => i.id === "7")!;
    expect(aerial.start).toBe(35);
    expect(aerial.mid).toBe(40);
    for (const raw of [stored, feed]) {
      const list = instancesFromJson(raw);
      expect(list.length).toBeGreaterThan(0);
      for (const i of list) expect(i.end).toBe(i.start);
    }
  });

  it("regression: dashboard Specific master specific-r1-pd-goals.json (check 1035) stays at start = end", () => {
    expect(hasXmlWindowMarker(goals)).toBe(false);
    const parsed = JSON.parse(goals);
    const dashboard = jsonEventsToInstances(parsed.allStatistics, { playerNumberByUid: playerNumberMapFromReport(parsed) });
    const lms = instancesFromJson(goals);
    expect(lms.length).toBeGreaterThan(0);
    expect(lms).toEqual(dashboard);
    for (const i of lms) expect(i.end).toBe(i.start);
  });

  it("a file graded against itself is 100% with the marker OFF", () => {
    for (const raw of [stored, analyst, feed, goals]) {
      const s = gradeJsonPair(raw, raw, { sport: "football" })!.summary;
      expect(s.accuracy).toBe(1);
      expect(s.exact).toBe(s.masterTotal);
    }
  });
});
