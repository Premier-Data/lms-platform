// @vitest-environment node
// Parity with reporting-dashboard check 362: master "Specific - R1 PD General AFC v PD General SC",
// analyst "Christian 2026_01_full_PD General AFC_PD General SC..xml", tolerance 5 (stored on the check).
// LMS check 15 holds the dashboard's legacy "Download JSON" of those two XMLs (relativeTime = <start>,
// no end, quarter 0, teamUid 0, playerUid 0). The dashboard grades the XMLs at codeTime(stat, start,
// end), so the LMS gives both files of such a pair the XML window. dash362-*.json were produced from
// dash362-*.xml with the dashboard's parseInstances + serializeInstancesToJson (before endRelativeTime).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  gradeJsonPair,
  instancesFromJson,
  isDashboardDownloadPair,
  isDashboardJsonDownload,
} from "./grade";
import { windowSecondsFor } from "./window-lengths";
import { jsonEventsToInstances, playerNumberMapFromReport, serializeInstancesToJson } from "./json-adapter";
import { canonicaliseTeams, compareInstances } from "./xml-compare";
import { scopeToOverlapPaired } from "./overlap-window";
import { instancesFromRaw } from "../port/api/accuracyChecks";
import { registerCheck, resetRegistry } from "../port/registry";
const FIX = join(__dirname, "__fixtures__");
const read = (f: string) => readFileSync(join(FIX, f), "utf8").replace(/^\uFEFF/, "");
const master = read("dash362-master.json");
const analyst = read("dash362-analyst.json");
const NAME = "Specific - R1 PD General AFC v PD General SC.JSON";
const events = (raw: string) => JSON.parse(raw).allStatistics;
const clock = (s: number) =>
  `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.round(s % 60)).padStart(2, "0")}`;
type Summary = NonNullable<ReturnType<typeof gradeJsonPair>>["summary"];
const counts = (x: Summary) => [
  x.exact + x.wrongStat + x.wrongPlayer + x.wrongTeam + x.missed + x.extra,
  x.exact,
  x.wrongStat,
  x.wrongPlayer,
  x.wrongTeam,
  x.missed,
  x.extra,
];
const grade = (m: string, a: string, tolerance?: number) =>
  gradeJsonPair(m, a, { masterFileName: NAME, sport: "football", tolerance })!.summary;
const MASTER_HEAD = ["01:10 Touch", "01:11 Carries", "01:16 Touch", "01:21 Touch", "01:23 Dribbles Unsuccessful"];
const ANALYST_HEAD = ["01:11 Touch", "01:11 Carries", "01:15 Carries", "01:17 Touch"];
const head = (list: { mid: number; stat: string }[], n: number) => list.slice(0, n).map((i) => `${clock(i.mid)} ${i.stat}`);

describe("accuracy parity: LMS check 15 = dashboard check 362", () => {
  beforeEach(resetRegistry);
  it("recognises legacy dashboard downloads by signature, and windows only a pair of them", () => {
    expect(isDashboardJsonDownload(events(master))).toBe(true);
    expect(isDashboardJsonDownload(events(analyst))).toBe(true);
    expect(isDashboardJsonDownload(events(read("lms12-master.json")))).toBe(true);
    expect(isDashboardJsonDownload(events(read("specific-r1-pd-goals.json")))).toBe(true);
    for (const f of ["pd-815-32797-export.json", "dash1063-analyst.json", "pd-834-35379-Training.json"]) {
      expect(isDashboardJsonDownload(events(read(f)))).toBe(false);
    }
    expect(isDashboardJsonDownload([])).toBe(false);
    expect(isDashboardJsonDownload(undefined)).toBe(false);
    expect(isDashboardDownloadPair(master, analyst)).toBe(true);
    // A download graded against a native feed stays at start = end (checks 12 and 1063).
    expect(isDashboardDownloadPair(read("lms12-master.json"), read("dash1063-analyst.json"))).toBe(false);
    expect(isDashboardDownloadPair(master, null)).toBe(false);
  });
  it("the source XMLs: 71 of 75 master windows are 10 s (4 are 0 s), all 63 analyst windows are 10 s", () => {
    const lens = (f: string) =>
      [...read(f).matchAll(/<start>([\d.]+)<\/start>\s*<end>([\d.]+)<\/end>/g)].map(
        (m) => Math.round((Number(m[2]) - Number(m[1])) * 1000) / 1000
      );
    expect(lens("dash362-master.xml").filter((l) => l === 10)).toHaveLength(71);
    expect(lens("dash362-master.xml").filter((l) => l !== 10)).toEqual([0, 0, 0, 0]);
    expect(lens("dash362-analyst.xml")).toHaveLength(63);
    expect(lens("dash362-analyst.xml").every((l) => l === 10)).toBe(true);
  });
  it("reproduces the dashboard counts at the check's tolerance 5: All 84, Exact 48, 5/1/0, Missed 21, Extra 9", () => {
    expect(counts(grade(master, analyst, 5))).toEqual([84, 48, 5, 1, 0, 21, 9]);
  });
  it("at the LMS default tolerance 3 the same files give 85/47/5/1/0/22/10", () => {
    expect(counts(grade(master, analyst))).toEqual([85, 47, 5, 1, 0, 22, 10]);
  });
  it("cause pinned: without the window (start = end) the pair gives the old LMS check 15 result 86/45/5/1/1/23/11", () => {
    const off = { xmlWindow: false, sport: "football" };
    const m = instancesFromJson(master, off);
    const a = instancesFromJson(analyst, off);
    for (const i of [...m, ...a]) expect(i.end).toBe(i.start);
    expect(m.slice(0, 5).map((i) => clock(i.mid))).toEqual(["01:05", "01:06", "01:11", "01:16", "01:18"]);
    const canon = canonicaliseTeams(m, a, 3, NAME);
    const scoped = scopeToOverlapPaired(canon.master, canon.analyst, 3, NAME);
    expect(counts(compareInstances(scoped.master, scoped.analyst, 3, NAME).summary)).toEqual([86, 45, 5, 1, 1, 23, 11]);
  });
  it("the compare page shows the dashboard's times and counts for the same check", () => {
    registerCheck(
      {
        check_no: 15,
        result_id: "r",
        item_id: "i",
        master_version: 1,
        current_master_version: 1,
        xml_master: master,
        xml_analyst: analyst,
        file_name_master: NAME,
        sport_key: "football",
        scope: { kind: "all", templateName: null, statCodes: [] },
        siblings: { count: 1, analysts: [] },
        anchored: true,
        stale: false,
      } as any,
      { isAdmin: true, isOwner: false }
    );
    const m = instancesFromRaw(master);
    const a = instancesFromRaw(analyst);
    expect(head(m, 5)).toEqual(MASTER_HEAD);
    expect(head(a, 4)).toEqual(ANALYST_HEAD);
    for (const i of [...m, ...a]) expect(i.end).toBe(i.start + windowSecondsFor(i.stat, i.id));
    const canon = canonicaliseTeams(m, a, 5, NAME);
    const scoped = scopeToOverlapPaired(canon.master, canon.analyst, 5, NAME);
    expect(counts(compareInstances(scoped.master, scoped.analyst, 5, NAME).summary)).toEqual([84, 48, 5, 1, 0, 21, 9]);
  });
  it("a newer download with endRelativeTime keeps its own windows and grades the same", () => {
    const win = { xmlWindow: true, sport: "football" };
    const m2 = serializeInstancesToJson(instancesFromJson(master, win));
    const a2 = serializeInstancesToJson(instancesFromJson(analyst, win));
    expect(events(m2).every((e: any) => typeof e.endRelativeTime === "number")).toBe(true);
    // Read on its own (no marker, no pair rule) the file already gives the dashboard's times.
    expect(head(instancesFromJson(m2, { sport: "football" }), 5)).toEqual(MASTER_HEAD);
    expect(counts(grade(m2, a2, 5))).toEqual([84, 48, 5, 1, 0, 21, 9]);
    // Its own end wins over the per-stat table: a 3 s window stays 3 s with the window forced on.
    const one = JSON.stringify({ allStatistics: [{ ...events(m2)[0], endRelativeTime: events(m2)[0].relativeTime + 3 }] });
    const [i] = instancesFromJson(one, win);
    expect(i.end - i.start).toBe(3);
  });
  it("regression: a lone download (check 1035 goals master) and native feeds stay at start = end", () => {
    const goals = read("specific-r1-pd-goals.json");
    const parsed = JSON.parse(goals);
    const dashboard = jsonEventsToInstances(parsed.allStatistics, { playerNumberByUid: playerNumberMapFromReport(parsed) });
    expect(instancesFromJson(goals)).toEqual(dashboard);
    for (const i of dashboard) expect(i.end).toBe(i.start);
  });
});
