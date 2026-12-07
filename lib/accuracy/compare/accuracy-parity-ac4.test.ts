// @vitest-environment node
// AC4: the comparison page and the server grade give the same score and row statuses as the
// dashboard comparer on the same master, learner file and scope. The 100% against 55% difference
// of the first report came from a different master file (accuracy-parity-r1.test.ts), so no claim
// is made that one master reproduces the other's number.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getAccuracyCheckById, instancesFromRaw } from "../port/api/accuracyChecks";
import { resetPortState } from "../port/port-state";
import { resetRegistry } from "../port/registry";
import { gradeAttempt } from "../grade-attempt";
import { installFakeServer } from "../test-helpers/fake-server";
import { ADMIN, OFFENSIVE, seed } from "../test-helpers/seed";
import { gradeJsonPair, instancesFromJson } from "./grade";
import { defaultMapStatName } from "./json-adapter";
import { scopeToOverlapPaired } from "./overlap-window";
import { filterInstancesToStats } from "./stat-scope";
import { canonicaliseTeams, compareInstances, type Instance } from "./xml-compare";

const FIX = join(__dirname, "__fixtures__");
const read = (f: string) => readFileSync(join(FIX, f), "utf8");
const teamtrack = read("pd-834-35379-Teamtrack_session.json");
const learner = read("pd-834-35379-Training.json");
const specific = read("specific-r1-pd-goals.json");

/** The dashboard path: parse without a sport, keep the template's stats, canonicalise, window, compare. */
function dashboard(master: string, analyst: string, codes?: string[]) {
  const stats = codes?.map((c) => defaultMapStatName("", c));
  let m = instancesFromJson(master);
  let a = instancesFromJson(analyst);
  if (stats) {
    m = filterInstancesToStats(m, stats);
    a = filterInstancesToStats(a, stats);
  }
  return compareLists(m, a);
}

/** What the page does with the two instance lists. */
function compareLists(m: Instance[], a: Instance[]) {
  const canon = canonicaliseTeams(m, a, 3, null);
  const s = scopeToOverlapPaired(canon.master, canon.analyst, 3, null);
  return compareInstances(s.master, s.analyst, 3, null);
}

const statuses = (r: ReturnType<typeof compareInstances>) =>
  r.rows.map((x) => [x.status, x.master?.stat ?? null, x.analyst?.stat ?? null]).sort((p, q) => JSON.stringify(p).localeCompare(JSON.stringify(q)));

describe("AC4 parity", () => {
  let server: ReturnType<typeof installFakeServer>;
  beforeEach(() => {
    resetRegistry();
    resetPortState();
  });
  afterEach(() => server?.restore());

  async function pagePath(master: string, scope: string[]) {
    const { db } = seed({ master, learner });
    db.tables.accuracy_results[0].stats_compared = scope;
    server = installFakeServer(db, ADMIN);
    const check = (await getAccuracyCheckById(1035))!;
    // The page reads both files through the shim, which applies the sport and the registry scope.
    return compareLists(instancesFromRaw(check.xml_master), instancesFromRaw(check.xml_analyst));
  }

  it("with the Offensive scope the page path and gradeAttempt both give 9 checked, 5 exact, 3 wrong stat, 1 missed, 1 extra", async () => {
    const page = await pagePath(teamtrack, OFFENSIVE);
    const server = gradeAttempt({ masterJson: teamtrack, learnerJson: learner, tolerance: 3, masterFileName: null, sportKey: "soccer", statCodes: OFFENSIVE })!;
    for (const s of [page.summary, server.result.summary]) {
      expect(s).toMatchObject({ masterTotal: 9, exact: 5, wrongStat: 3, wrongPlayer: 0, wrongTeam: 0, missed: 1, extra: 1 });
      expect(s.accuracy).toBeCloseTo(5 / 9, 5);
    }
    // The page path and the server give the same rows.
    expect(statuses(page)).toEqual(statuses(server.result));
    // And the same rows as the dashboard comparer on the same pair and scope.
    const dash = dashboard(teamtrack, learner, OFFENSIVE);
    expect(page.summary).toEqual(dash.summary);
    expect(statuses(page)).toEqual(statuses(dash));
  });

  it("with no scope both paths equal the dashboard comparer", async () => {
    const page = await pagePath(teamtrack, []);
    const server = gradeJsonPair(teamtrack, learner, { sport: "soccer" })!;
    const dash = dashboard(teamtrack, learner);
    expect(page.summary).toEqual(dash.summary);
    expect(server.summary).toEqual(dash.summary);
    expect(statuses(page)).toEqual(statuses(dash));
  });

  it("the dashboard's Specific master against itself is 11 of 11", async () => {
    const { db } = seed({ master: specific, learner: specific });
    db.tables.accuracy_results[0].stats_compared = [];
    server = installFakeServer(db, ADMIN);
    const check = (await getAccuracyCheckById(1035))!;
    const page = compareLists(instancesFromRaw(check.xml_master), instancesFromRaw(check.xml_analyst));
    expect(page.summary).toMatchObject({ masterTotal: 11, exact: 11 });
    expect(page.summary.accuracy).toBe(1);
    expect(gradeJsonPair(specific, specific, { sport: "soccer" })!.summary).toMatchObject({ masterTotal: 11, exact: 11 });
  });
});
