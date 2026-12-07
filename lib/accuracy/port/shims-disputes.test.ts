// @vitest-environment node
// The dispute shims against the real handlers over a fake database.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getAccuracyChecksMeta, getAccuracyCheckById } from "./api/accuracyChecks";
import {
  addDisputeComment,
  createDispute,
  getAllDisputes,
  getDisputeComments,
  getDisputesForCheck,
  invalidateAllDisputesCache,
  resolveDispute,
  withMasterOutcome,
} from "./api/disputes";
import { registerTranslator } from "./i18n-bridge";
import { resetPortState, setPortState } from "./port-state";
import { resetRegistry } from "./registry";
import { installFakeServer } from "../test-helpers/fake-server";
import type { FakeDb } from "../test-helpers/fake-supabase";
import { ADMIN, L1, L2, RESULT, seed } from "../test-helpers/seed";

let db: FakeDb;
let graded: ReturnType<typeof seed>["graded"];
let server: ReturnType<typeof installFakeServer>;

function as(user: string, admin: boolean) {
  server?.restore();
  server = installFakeServer(db, user);
  setPortState({ isAdmin: admin });
  invalidateAllDisputesCache();
}

beforeEach(() => {
  ({ db, graded } = seed());
  registerTranslator(null);
  resetRegistry();
  resetPortState();
  as(L1, false);
});
afterEach(() => server.restore());

const wrongStat = () => graded.result.rows.find((r) => r.status === "wrong_stat")!.master!;

function addDisputes(n: number) {
  for (let i = 1; i <= n; i++) {
    db.tables.accuracy_disputes.push({
      id: i, result_id: RESULT, instance_id: `i${i}`, side: "master", status: "open",
      created_at: new Date(Date.now() - i * 1000).toISOString(), raised_by: "Lee", raised_by_user_id: L1, deleted_at: null,
      category: null, reason: null, stat: "s", player: null, team: null, code_time: 1, resolved_by: null, resolved_at: null,
      resolution_note: null, resolved_master_version: null, deleted_by: null,
    });
  }
}

describe("getDisputesForCheck", () => {
  it("requests the per-check form and never the list URL", async () => {
    await createDispute({ checkId: 1035, instanceId: wrongStat().id, side: "master", reason: "r" });
    server.calls.length = 0;
    const list = await getDisputesForCheck(1035);
    expect(list).toHaveLength(1);
    expect(server.calls.map((c) => c.url)).toEqual(["/api/accuracy/disputes?check_no=1035"]);
  });
});

describe("getAllDisputes", () => {
  it("merges two full pages and a short page once", async () => {
    addDisputes(2500);
    as(ADMIN, true);
    const all = await getAllDisputes();
    expect(all).toHaveLength(2500);
    const urls = server.calls.map((c) => c.url);
    expect(urls).toHaveLength(3);
    expect(urls[0]).toContain("page=1");
    expect(urls[2]).toContain("page=3");
    // Cached: a second call does not fetch again, and the meta comes from the same pages.
    await getAllDisputes();
    expect(server.calls).toHaveLength(3);
    const meta = await getAccuracyChecksMeta();
    expect(meta.map((c) => c.id)).toEqual([1035]);
    expect(server.calls).toHaveLength(3);
  });

  it("sends archived=1 only for admins", async () => {
    addDisputes(1);
    await getAllDisputes();
    expect(server.calls[0].url).not.toContain("archived");
    as(ADMIN, true);
    await getAllDisputes();
    expect(server.calls[0].url).toContain("archived=1");
  });
});

describe("resolveDispute", () => {
  async function raise() {
    return createDispute({ checkId: 1035, instanceId: wrongStat().id, side: "master" });
  }

  it("returns normally on a 409 already_resolved with the same status and throws when it differs", async () => {
    const d = await raise();
    as(ADMIN, true);
    await resolveDispute(d.id, "confirmed", "Ada", null);
    await expect(resolveDispute(d.id, "confirmed", "Ada", null)).resolves.toBeUndefined();
    await expect(resolveDispute(d.id, "denied", "Ada", null)).rejects.toThrow(/already_resolved/);
  });

  it("accept sends master_change none, reject does not", async () => {
    const d = await raise();
    const e = await createDispute({ checkId: 1035, instanceId: graded.result.rows.find((r) => r.status === "missed")!.master!.id, side: "master" });
    as(ADMIN, true);
    await resolveDispute(d.id, "confirmed", "Ada", "ok");
    await resolveDispute(e.id, "denied", "Ada", null);
    const patches = server.calls.filter((c) => c.method === "PATCH");
    expect(patches[0].body).toMatchObject({ action: "resolve", status: "confirmed", master_change: "none", note: "ok" });
    expect("master_change" in patches[1].body).toBe(false);
  });

  it("appends the master outcome to the resolution text", () => {
    const base: any = { id: 1, status: "confirmed", resolution_note: "fine", resolved_master_version: 4 };
    expect(withMasterOutcome(base).resolution_note).toBe("fine (master v4)");
    expect(withMasterOutcome({ ...base, resolved_master_version: null, resolution_note: null }).resolution_note).toBe("(no master change)");
    expect(withMasterOutcome({ ...base, status: "denied" }).resolution_note).toBe("fine");
    expect("resolved_master_version" in withMasterOutcome(base)).toBe(false);
  });
});

describe("comments", () => {
  it("throw an error carrying the route status on 403", async () => {
    const d = await createDispute({ checkId: 1035, instanceId: wrongStat().id, side: "master" });
    as(L2, false);
    await expect(getDisputeComments(d.id)).rejects.toMatchObject({ status: 403 });
    await expect(addDisputeComment(d.id, "hi")).rejects.toMatchObject({ status: 403 });
    as(L1, false);
    const c = await addDisputeComment(d.id, "hello");
    expect(c.author_role).toBe("learner");
    expect((await getDisputeComments(d.id)).map((x) => x.body)).toEqual(["hello"]);
  });
});

describe("compare page flow", () => {
  it("a learner opens their own check and raises a dispute through the shims", async () => {
    const check = await getAccuracyCheckById(1035);
    expect(check?.id).toBe(1035);
    const d = await createDispute({ checkId: check!.id, instanceId: wrongStat().id, side: "master", reason: "Wrong code" });
    expect(d).toMatchObject({ check_id: 1035, status: "open", raised_by: "Lee Learner" });
    invalidateAllDisputesCache();
    expect(await getDisputesForCheck(1035)).toHaveLength(1);
  });
});
