// @vitest-environment node
// Parity with reporting-dashboard check 1055: SportsCode XML master "Specific - R1 PD Passing AFC v PD
// Passing SC", analyst "HUY HOANG - RD1 PASSING.JSON". The LMS stores the master as start-time JSON
// (relativeTime = <start>, no end); the test builds that JSON from the real XML. With the
// __lms_xml_window marker each event gets start + windowSecondsFor(stat), so the one hand-added
// "Through Balls" (start 102, end 102) sits at 01:42, as on the dashboard.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gradeJsonPair, instancesFromJson } from "./grade";
import { canonicaliseTeams, codeTime, compareInstances, type Instance } from "./xml-compare";
import { scopeToOverlapPaired } from "./overlap-window";
import { windowSecondsFor } from "./window-lengths";
import { withXmlWindow } from "../master-window";

const FIX = join(__dirname, "__fixtures__");
const read = (f: string) => readFileSync(join(FIX, f), "utf8").replace(/^\uFEFF/, "");
const xml = read("dash1055-master.xml");
const analyst = read("dash1055-analyst-huy-hoang-rd1-passing.json");
const NAME = "Specific - R1 PD Passing AFC v PD Passing SC";

// Inverse of the adapter's stat labels for the labels this master uses.
const CODE_BY_STAT: Record<string, string> = {
  "Kick Offs": "KickOff",
  "Short Passes Successful": "ShortPassEffective",
  "Short Passes Unsuccessful": "ShortPassIneffective",
  "Long Passes Successful": "LongPassEffective",
  "Long Passes Unsuccessful": "LongPassIneffective",
  "Through Balls": "ThroughBall",
  "Through Balls Successful": "ThroughBallEffective",
  "Through Balls Unsuccessful": "ThroughBallIneffective",
  "Crosses Successful": "CrossEffective",
  "Crosses Unsuccesful": "CrossIneffective",
  Corners: "Corner",
  Header: "Header",
};
// Regex read of the XML (the DOM parser is browser only): id, start, end, team, player label, stat.
const xmlInstances = [...xml.matchAll(/<instance>([\s\S]*?)<\/instance>/g)].map((m) => {
  const b = m[1];
  const tag = (t: string) => b.match(new RegExp(`<${t}>([^<]*)</${t}>`))?.[1].trim() ?? "";
  const label = (g: string) => b.match(new RegExp(`<group>${g}</group>\\s*<text>([^<]*)</text>`))?.[1].trim() ?? "";
  const stat = [...b.matchAll(/<group>([^<]*)<\/group>\s*<text>([^<]*)<\/text>/g)].find(
    (l) => l[1] !== "Team" && l[1] !== "Player"
  )![2].trim();
  const start = Number(tag("start"));
  const end = Number(tag("end"));
  const playerRaw = label("Player");
  return {
    id: tag("ID"),
    start,
    end,
    mid: codeTime(stat, start, end),
    team: label("Team"),
    playerRaw,
    playerNumber: Number(tag("code").match(/#(\d+)/)?.[1] ?? NaN),
    stat,
  };
});
const stored = JSON.stringify({
  allStatistics: xmlInstances.map((i, k) => ({
    uid: i.id || String(k),
    quarter: 0,
    relativeTime: i.start,
    statTypeCode: CODE_BY_STAT[i.stat],
    statTypeName: i.stat,
    playerName: i.playerRaw,
    playerNumber: i.playerNumber,
    playerUid: 0,
    teamName: i.team,
    teamUid: 0,
  })),
});
// Original SportsCode instances have numeric IDs; GUID ids are hand-added in the dashboard editor.
const numeric = () => xmlInstances.filter((i) => /^\d+$/.test(i.id));
const marked = withXmlWindow(stored, true);

describe("accuracy parity: LMS = dashboard check 1055 with per-stat windows", () => {
  it("the fixture is real XML: one hand-added 0 s Through Balls, 10 s windows on SportsCode instances", () => {
    expect(xmlInstances).toHaveLength(89);
    for (const i of xmlInstances) expect(CODE_BY_STAT[i.stat]).toBeDefined();
    const tb = xmlInstances.filter((i) => i.stat === "Through Balls");
    expect(tb.map((i) => [i.id, i.start, i.end])).toEqual([["4d9a74da-544e-45ef-990c-ccac92beed8b", 102, 102]]);
    for (const i of numeric()) expect(i.end - i.start).toBe(10);
    // Hand-added (GUID) instances: the Through Ball (0 s) and one Short Pass (4 s, see notes).
    expect(xmlInstances.filter((i) => !/^\d+$/.test(i.id)).map((i) => [i.stat, i.end - i.start])).toEqual([
      ["Through Balls", 0],
      ["Short Passes Successful", 4],
    ]);
  });

  it("the table gives every SportsCode window in this master (Corners: 20 s in the table, 10 s here)", () => {
    for (const i of numeric()) {
      if (i.stat === "Corners") continue;
      expect(windowSecondsFor(i.stat, i.id)).toBe(i.end - i.start);
    }
    expect(windowSecondsFor("Corners", "1")).toBe(20);
    expect(windowSecondsFor("Through Balls")).toBe(0);
    expect(windowSecondsFor("Short Passes Successful", "5ab7716c-aa26-4467-882f-31f4b51e9c40")).toBe(0);
  });

  it("marked master: the Through Ball is at 01:42, not 01:47", () => {
    const m = instancesFromJson(marked, { sport: "football" });
    const tb = m.find((i) => i.stat === "Through Balls")!;
    expect([tb.start, tb.end, tb.mid]).toEqual([102, 102, 102]);
  });

  it("marked master gives the dashboard code time for every event except the 4 s hand-added Short Pass", () => {
    const m = instancesFromJson(marked, { sport: "football" });
    expect(m).toHaveLength(89);
    const dash = new Map(xmlInstances.map((i) => [i.id, i.mid]));
    const off = m.filter((i) => i.mid !== dash.get(i.id)).map((i) => [i.stat, i.mid, dash.get(i.id)]);
    expect(off).toEqual([["Short Passes Successful", 328, 330]]);
  });

  it("grades like the dashboard grading the XML: All 94, Exact 61, Wrong stat 19, Wrong player 5, Wrong team 1, Missed 3, Extra 5", () => {
    const lms = gradeJsonPair(marked, analyst, { masterFileName: NAME, sport: "football" })!.summary;
    // Reference: the same compare path fed the XML's own start/end/code time.
    const byId = new Map(instancesFromJson(marked, { sport: "football" }).map((i) => [i.id, i]));
    const real: Instance[] = xmlInstances.map((x) => ({ ...byId.get(x.id)!, end: x.end, mid: x.mid }));
    const an = instancesFromJson(analyst, { sport: "football" });
    const canon = canonicaliseTeams(real, an, 3, NAME);
    const scoped = scopeToOverlapPaired(canon.master, canon.analyst, 3, NAME);
    const xmlSummary = compareInstances(scoped.master, scoped.analyst, 3, NAME).summary;
    expect(lms).toEqual(xmlSummary);
    expect(lms).toMatchObject({ exact: 61, wrongStat: 19, wrongPlayer: 5, wrongTeam: 1, missed: 3, extra: 5 });
    expect(lms.exact + lms.wrongStat + lms.wrongPlayer + lms.wrongTeam + lms.missed + lms.extra).toBe(94);
  });

  it("without the marker nothing is windowed", () => {
    const m = instancesFromJson(stored, { sport: "football" });
    expect(m.length).toBe(89);
    for (const i of m) expect(i.end).toBe(i.start);
  });
});