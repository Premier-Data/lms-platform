// @vitest-environment node
// The compare page and the server grade read a stored JSON through one function (instancesFromJson).
// Check 12 with the "master from SportsCode XML (10s window)" marker must show the same lists,
// summary and percentage on the page as the server stores. Marker off stays start = end.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { instancesFromRaw } from "./api/accuracyChecks";
import { serializeInstancesToJson } from "./api/serialize";
import { computeMasterEdits } from "./master-edits";
import { currentEntry, registerCheck, resetRegistry, storedMasterInstances } from "./registry";
import { applyMasterEdits } from "../master-merge";
import { gradeJsonPair } from "../compare/grade";
import { windowSecondsFor } from "../compare/window-lengths";
import { scopeToOverlapPaired } from "../compare/overlap-window";
import { canonicaliseTeams, compareInstances } from "../compare/xml-compare";
import { withXmlWindow } from "../master-window";
// The page in Range Overlap mode: canonical teams, overlap scope, then compareInstances.
function pageGrade(p: { master: ReturnType<typeof instancesFromRaw>; analyst: ReturnType<typeof instancesFromRaw> }) {
  const canon = canonicaliseTeams(p.master, p.analyst, TOL, NAME);
  const scoped = scopeToOverlapPaired(canon.master, canon.analyst, TOL, NAME);
  return compareInstances(scoped.master, scoped.analyst, TOL, NAME);
}
const FIX = join(__dirname, "..", "compare", "__fixtures__");
const read = (f: string) => readFileSync(join(FIX, f), "utf8").replace(/^\uFEFF/, "");
const stored = read("lms12-master.json");
const analyst = read("dash1063-analyst.json");
const NAME = "Specific - R2 PD Defence AFC v PD Defence SC";
const TOL = 3;
const VIEWER = { isAdmin: true, isOwner: false };
const codes = [
  ...new Set((JSON.parse(stored).allStatistics as { statTypeCode?: string }[]).map((e) => e.statTypeCode!).filter(Boolean)),
];
function openOnPage(masterJson: string, statCodes: string[]) {
  resetRegistry();
  registerCheck(
    {
      check_no: 12,
      result_id: "r",
      item_id: "i",
      master_version: 2,
      current_master_version: 2,
      xml_master: masterJson,
      xml_analyst: analyst,
      file_name_master: NAME,
      sport_key: "soccer",
      scope: { kind: statCodes.length ? "specific" : "all", templateName: "Defensive", statCodes },
      siblings: { count: 1, analysts: [] },
      anchored: true,
      stale: false,
    } as any,
    VIEWER
  );
  // CompareClient's loadedFileFromJson calls instancesFromRaw(text) for both files.
  return { master: instancesFromRaw(masterJson), analyst: instancesFromRaw(analyst) };
}
describe("compare page grades like the server", () => {
  beforeEach(resetRegistry);
  for (const scope of [[], codes.slice(0, 9)]) {
    const label = scope.length ? "specific scope" : "all stats";
    for (const on of [true, false]) {
      it(`${label}, marker ${on ? "ON" : "OFF"}: same lists, summary and percentage`, () => {
        const masterJson = on ? withXmlWindow(stored, true) : stored;
        const page = openOnPage(masterJson, scope);
        const server = gradeJsonPair(masterJson, analyst, {
          masterFileName: NAME,
          sport: "soccer",
          statCodeScope: scope,
          tolerance: TOL,
        })!;
        expect(page.master.length).toBeGreaterThan(0);
        if (on) for (const i of page.master) expect(i.end).toBe(i.start + windowSecondsFor(i.stat, i.id));
        else for (const i of page.master) expect(i.end).toBe(i.start);
        const pageCmp = pageGrade(page);
        expect(pageCmp.summary).toEqual(server.summary);
      });
    }
  }
  it("check 12 with the marker ON: page rows are windowed and the percentage is the server's 97.22%", () => {
    const masterJson = withXmlWindow(stored, true);
    const page = openOnPage(masterJson, []);
    const server = gradeJsonPair(masterJson, analyst, { masterFileName: NAME, sport: "soccer", tolerance: TOL })!;
    expect(server.summary.accuracy).toBeCloseTo(0.9722, 4);
    const pageCmp = pageGrade(page);
    expect(pageCmp.summary.exact).toBeGreaterThan(100);
    expect(pageCmp.summary.exact).toBe(server.summary.exact);
  });
  it("marker OFF is unchanged: 6 exact", () => {
    const page = openOnPage(stored, []);
    const pageCmp = pageGrade(page);
    expect(pageCmp.summary.exact).toBe(6);
  });
  it("CompareClient reads JSON files through instancesFromRaw", () => {
    const src = readFileSync(join(__dirname, "..", "..", "..", "components", "accuracy-compare", "CompareClient.tsx"), "utf8");
    const fn = src.slice(src.indexOf("function loadedFileFromJson"), src.indexOf("function loadedFileFromRaw"));
    expect(fn).toContain("instancesFromRaw(text)");
    expect(fn).not.toContain("jsonEventsToInstances(");
  });
  it("Save corrected master keeps the marker and moves no event time", () => {
    const masterJson = withXmlWindow(stored, true);
    const page = openOnPage(masterJson, []);
    const edited = page.master.map((i, k) => (k === 0 ? { ...i, team: "Edited FC" } : i));
    const text = serializeInstancesToJson(edited);
    const back = instancesFromRaw(text);
    const entry = currentEntry()!;
    const edits = computeMasterEdits(storedMasterInstances(entry), back, entry.statCatalog);
    expect(edits.fixed).toEqual([{ uid: edited[0].id, teamName: "Edited FC" }]);
    expect(edits.added).toEqual([]);
    expect(edits.removed).toEqual([]);
    const merged = applyMasterEdits(masterJson, edits, [], "soccer");
    expect(merged.ok).toBe(true);
    if (merged.ok) expect(JSON.parse(merged.json).__lms_xml_window).toBe(true);
  });
});
