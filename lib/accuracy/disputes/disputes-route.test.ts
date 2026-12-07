// @vitest-environment node
// Dispute handlers with a fake database: raise, resolve, comments, per-check and list loaders.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it } from "vitest";
import { handleCommentsGet, handleCommentsPost, handleDisputePatch, handleDisputePost } from "./handlers";
import { loadDisputes, loadDisputesForCheck } from "./load-disputes";
import { archiveCutoffIso } from "./archive-cutoff";
import { handleMasterSave } from "../masters-handlers";
import type { FakeDb } from "../test-helpers/fake-supabase";
import { ADMIN, L1, L2, OFFENSIVE, RESULT, SUPER, depsFor, learnerText, masterText, seed } from "../test-helpers/seed";

let db: FakeDb;
let graded: ReturnType<typeof seed>["graded"];
let notified: any[];

beforeEach(() => {
  ({ db, graded } = seed());
  notified = [];
});

const rowWith = (status: string) => graded.result.rows.find((r) => r.status === status)!;
const wrongStat = () => rowWith("wrong_stat");
const missed = () => rowWith("missed");
const extra = () => rowWith("extra");
const post = (user: string | null, body: any) =>
  handleDisputePost(depsFor(db, user, notified) as any, { check_no: 1035, side: "master", reason: "because", ...body });

describe("POST disputes", () => {
  it("the owner raises on a wrong-stat row, the dto uses check_id and hides internal ids, supervisors are notified", async () => {
    const r = await post(L1, { instance_id: wrongStat().master!.id });
    expect(r.status).toBe(201);
    const d = r.body.dispute as any;
    expect(d).toMatchObject({ check_id: 1035, status: "open", side: "master", raised_by: "Lee Learner", reason: "because" });
    expect("result_id" in d).toBe(false);
    expect("raised_by_user_id" in d).toBe(false);
    expect(d.stat).toBe(wrongStat().master!.stat);
    expect(notified.map((n) => n.userId).sort()).toEqual([ADMIN, SUPER].sort());
    expect(notified[0].link).toBe("/accuracy/disputes");
  });

  it("derives the snapshot on the server and ignores the body", async () => {
    const r = await post(L1, { instance_id: wrongStat().master!.id, stat: "Hacked", player: "X", code_time: 1 });
    expect((r.body.dispute as any).stat).not.toBe("Hacked");
  });

  it("a learner who does not own the attempt gets 404 and nothing is stored", async () => {
    const r = await post(L2, { instance_id: wrongStat().master!.id });
    expect(r.status).toBe(404);
    expect(db.tables.accuracy_disputes).toHaveLength(0);
  });

  it("an admin who is not the owner may flag missed and extra rows only", async () => {
    expect((await post(ADMIN, { instance_id: wrongStat().master!.id })).status).toBe(403);
    expect((await post(ADMIN, { instance_id: missed().master!.id })).status).toBe(201);
    expect((await post(SUPER, { instance_id: extra().analyst!.id, side: "analyst" })).status).toBe(201);
  });

  it("422 for an instance that is not on that side, 422 when the files have no uids", async () => {
    expect((await post(L1, { instance_id: "nope" })).status).toBe(422);
    expect((await post(L1, { instance_id: "nope" })).body.error).toBe("instance_not_found");
    const bare = JSON.stringify({ allStatistics: JSON.parse(learnerText).allStatistics.map((e: any) => ({ ...e, uid: undefined })) });
    const s = seed({ learner: bare });
    const r = await handleDisputePost(depsFor(s.db, L1) as any, { check_no: 1035, side: "master", instance_id: "x" });
    expect(r.status).toBe(422);
    expect(r.body.error).toBe("instance_not_anchored");
  });

  it("validates the body", async () => {
    expect((await post(L1, { instance_id: "", })).status).toBe(400);
    expect((await post(L1, { instance_id: "a", side: "x" })).status).toBe(400);
    expect((await post(L1, { instance_id: "a", category: "nope" })).status).toBe(400);
    expect((await post(L1, { instance_id: "a", check_no: "abc" })).status).toBe(400);
    expect((await post(L1, { instance_id: "a", reason: "x".repeat(1001) })).status).toBe(400);
  });

  it("re-flagging an active dispute updates the reason without changing the status or notifying again", async () => {
    const id = wrongStat().master!.id;
    await post(L1, { instance_id: id });
    notified.length = 0;
    const r = await post(L1, { instance_id: id, reason: "new reason" });
    expect(r.status).toBe(200);
    expect((r.body.dispute as any).reason).toBe("new reason");
    expect(db.tables.accuracy_disputes).toHaveLength(1);
    expect(notified).toHaveLength(0);
  });

  it("re-flagging an admin-deleted dispute leaves it deleted with its reason", async () => {
    const id = wrongStat().master!.id;
    await post(L1, { instance_id: id });
    db.tables.accuracy_disputes[0].deleted_at = "2026-05-02T00:00:00Z";
    db.tables.accuracy_disputes[0].deleted_by = "Ada Admin";
    const r = await post(L1, { instance_id: id, reason: "other" });
    expect(r.status).toBe(200);
    expect(db.tables.accuracy_disputes[0].deleted_at).toBe("2026-05-02T00:00:00Z");
    expect(db.tables.accuracy_disputes[0].reason).toBe("because");
    expect(db.tables.accuracy_disputes).toHaveLength(1);
  });
  it("re-flagging a resolved dispute keeps its status and reason", async () => {
    const id = wrongStat().master!.id;
    await post(L1, { instance_id: id });
    db.tables.accuracy_disputes[0].status = "denied";
    const r = await post(L1, { instance_id: id, reason: "other" });
    expect(r.status).toBe(200);
    expect((r.body.dispute as any).status).toBe("denied");
    expect(db.tables.accuracy_disputes[0].status).toBe("denied");
    expect(db.tables.accuracy_disputes[0].reason).toBe("because");
  });
});

async function raise(): Promise<number> {
  const r = await post(L1, { instance_id: wrongStat().master!.id });
  return (r.body.dispute as any).id as number;
}
const patch = (user: string, id: number, body: any) =>
  handleDisputePatch(depsFor(db, user, notified) as any, String(id), body);

describe("PATCH disputes", () => {
  it("only admins may resolve, delete or restore", async () => {
    const id = await raise();
    for (const body of [{ action: "resolve", status: "denied" }, { action: "delete" }, { action: "restore" }]) {
      expect((await patch(L1, id, body)).status).toBe(403);
      expect((await patch(L2, id, body)).status).toBe(403);
    }
  });

  it("confirmed without master_change is 400, with master_change none it stores null", async () => {
    const id = await raise();
    const bad = await patch(ADMIN, id, { action: "resolve", status: "confirmed" });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe("master_change_required");
    const ok = await patch(ADMIN, id, { action: "resolve", status: "confirmed", master_change: "none", note: "fine" });
    expect(ok.status).toBe(200);
    expect(ok.body.dispute).toMatchObject({ status: "confirmed", resolved_master_version: null, resolved_by: "Ada Admin", resolution_note: "fine" });
  });

  it("denied needs no extra field and leaves the score unchanged", async () => {
    const id = await raise();
    const before = db.tables.accuracy_results[0].accuracy;
    const r = await patch(SUPER, id, { action: "resolve", status: "denied" });
    expect(r.status).toBe(200);
    expect(r.body.dispute).toMatchObject({ status: "denied" });
    expect(db.tables.accuracy_results[0].accuracy).toBe(before);
    expect(notified.find((n) => n.userId === L1)?.link).toBe("/accuracy/compare?check=1035");
  });

  it("a second resolve is 409 already_resolved and reports the stored status", async () => {
    const id = await raise();
    await patch(ADMIN, id, { action: "resolve", status: "denied" });
    const r = await patch(ADMIN, id, { action: "resolve", status: "confirmed", master_change: "none" });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ error: "already_resolved", status: "denied" });
  });

  it("auto-links only a supervisor edit made since the dispute was raised", async () => {
    const id = await raise();
    const created = db.tables.accuracy_disputes[0].created_at as string;
    const later = new Date(Date.parse(created) + 1000).toISOString();
    const v = (n: number, source: string) => ({ id: `v${n}`, item_id: "11111111-1111-4111-8111-111111111111", version: n, source, created_at: later, created_by: ADMIN });
    db.tables.accuracy_master_versions.push(v(2, "upload"), v(3, "backfill"));
    const none = await patch(ADMIN, id, { action: "resolve", status: "confirmed", master_change: "none" });
    expect((none.body.dispute as any).resolved_master_version).toBeNull();

    const id2 = (await post(L1, { instance_id: missed().master!.id })).body.dispute as any;
    db.tables.accuracy_disputes[1].created_at = created;
    db.tables.accuracy_master_versions.push(v(4, "edit"));
    const linked = await patch(ADMIN, id2.id, { action: "resolve", status: "confirmed", master_change: "none" });
    expect((linked.body.dispute as any).resolved_master_version).toBe(4);
  });

  it("delete and restore", async () => {
    const id = await raise();
    const del = await patch(ADMIN, id, { action: "delete" });
    expect((del.body.dispute as any).deleted_at).not.toBeNull();
    expect((await patch(ADMIN, id, { action: "resolve", status: "denied" })).status).toBe(409);
    const res = await patch(ADMIN, id, { action: "restore" });
    expect((res.body.dispute as any).deleted_at).toBeNull();
  });
});

describe("save and accept in either order", () => {
  const saveFix = (disputeId?: number) => {
    const target = graded.result.rows.find((r) => r.status === "wrong_stat")!.master!;
    const ev = JSON.parse(masterText).allStatistics.find((e: any) => String(e.uid) === target.id);
    return handleMasterSave(depsFor(db, ADMIN, notified) as any, {
      item_id: "11111111-1111-4111-8111-111111111111",
      expected_version: 1,
      edits: { fixed: [{ uid: target.id, teamName: ev.teamName === "A" ? "B" : `${ev.teamName} x` }], removed: [], added: [] },
      scope_codes: OFFENSIVE,
      result_id: RESULT,
      ...(disputeId ? { dispute_id: disputeId } : {}),
    });
  };

  it("save with dispute_id confirms it with the version, then Accept is 409 already_resolved with status confirmed", async () => {
    const id = await raise();
    const s = await saveFix(id);
    expect(s.status).toBe(200);
    expect(s.body).toMatchObject({ version: 2, dispute: "confirmed" });
    expect(db.tables.accuracy_disputes[0]).toMatchObject({ status: "confirmed", resolved_master_version: 2 });
    const r = await patch(ADMIN, id, { action: "resolve", status: "confirmed", master_change: "none" });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ error: "already_resolved", status: "confirmed" });
  });

  it("Accept without a master change first leaves null, a later save reports dispute unchanged", async () => {
    const id = await raise();
    await patch(ADMIN, id, { action: "resolve", status: "confirmed", master_change: "none" });
    const s = await saveFix(id);
    expect(s.body.dispute).toBe("unchanged");
    expect(db.tables.accuracy_disputes[0].resolved_master_version).toBeNull();
  });

  it("a save without dispute_id, then Accept links the new edit version", async () => {
    const id = await raise();
    db.tables.accuracy_disputes[0].created_at = "2026-01-01T00:00:00Z";
    await saveFix();
    const r = await patch(ADMIN, id, { action: "resolve", status: "confirmed", master_change: "none" });
    expect((r.body.dispute as any).resolved_master_version).toBe(2);
  });
});

describe("comments", () => {
  const get = (user: string, id: number) => handleCommentsGet(depsFor(db, user) as any, String(id));
  const add = (user: string, id: number, body: unknown) =>
    handleCommentsPost(depsFor(db, user, notified) as any, String(id), { body });

  it("owner and admin can post and read, the author comes from the viewer", async () => {
    const id = await raise();
    notified.length = 0;
    const a = await add(L1, id, "hello");
    expect(a.status).toBe(201);
    expect(a.body.comment).toMatchObject({ author_name: "Lee Learner", author_role: "learner", body: "hello" });
    expect(notified.map((n) => n.userId).sort()).toEqual([ADMIN, SUPER].sort());
    notified.length = 0;
    const b = await add(ADMIN, id, "reply");
    expect(b.status).toBe(201);
    expect((b.body.comment as any).author_role).toBe("supervisor");
    expect(notified.map((n) => n.userId)).toEqual([L1]);
    for (const u of [L1, ADMIN, SUPER]) {
      const r = await get(u, id);
      expect(r.status).toBe(200);
      expect((r.body.comments as any[]).map((c) => c.body)).toEqual(["hello", "reply"]);
    }
  });

  it("a learner outside the dispute gets 403 with no comment data", async () => {
    const id = await raise();
    await add(L1, id, "private");
    const g = await get(L2, id);
    expect(g.status).toBe(403);
    expect(JSON.stringify(g.body)).not.toContain("private");
    expect((await add(L2, id, "x")).status).toBe(403);
  });

  it("validates the text, refuses a deleted dispute and the 501st comment", async () => {
    const id = await raise();
    expect((await add(L1, id, "   ")).body.error).toBe("invalid_comment");
    expect((await add(L1, id, "x".repeat(2001))).status).toBe(400);
    for (let i = 0; i < 500; i++) db.tables.accuracy_dispute_comments.push({ id: 1000 + i, dispute_id: id, author_id: L1, author_name: "n", author_role: "learner", body: "b", created_at: "2026-05-01T00:00:00Z" });
    const full = await add(L1, id, "one more");
    expect(full.status).toBe(409);
    expect(full.body.error).toBe("comment_limit");
    db.tables.accuracy_disputes[0].deleted_at = "2026-05-02T00:00:00Z";
    expect((await add(L1, id, "x")).body.error).toBe("dispute_deleted");
  });
});

describe("per-check and list loaders", () => {
  const session = (u: string) => depsFor(db, u).session;
  const admin = () => depsFor(db, ADMIN).admin;

  it("?check_no returns a 20-day-old dispute with no archive cutoff, the list form does not", async () => {
    const id = await raise();
    const old = new Date(Date.now() - 20 * 86_400_000).toISOString();
    db.tables.accuracy_disputes.find((d) => d.id === id)!.created_at = old;
    db.log.length = 0;
    const one = await loadDisputesForCheck({ session: session(L1), checkNo: 1035 });
    expect(one.ok && one.disputes).toHaveLength(1);
    expect(db.log.some((l) => l.filters.some((f) => f.kind === "gte"))).toBe(false);
    const list = await loadDisputes({ session: session(L1), admin: admin(), viewer: { isAdmin: false } });
    expect(list.ok && list.body.disputes).toHaveLength(0);
  });

  it("another learner's check number gives an empty list", async () => {
    await raise();
    const r = await loadDisputesForCheck({ session: session(L2), checkNo: 1035 });
    expect(r).toEqual({ ok: true, disputes: [] });
  });

  it("the list carries the cutoff for learners and admins, none with archived=1 for an admin, and ignores archived for a learner", async () => {
    await raise();
    const now = new Date();
    for (const [user, viewer, archived, expectCut] of [
      [L1, { isAdmin: false }, false, true],
      [L1, { isAdmin: false }, true, true],
      [ADMIN, { isAdmin: true }, false, true],
      [ADMIN, { isAdmin: true }, true, false],
    ] as const) {
      db.log.length = 0;
      await loadDisputes({ session: session(user), admin: admin(), viewer, archived, now });
      const cut = db.log.find((l) => l.table === "accuracy_disputes")!.filters.find((f) => f.kind === "gte");
      expect(!!cut).toBe(expectCut);
      if (cut) expect(cut.val).toBe(archiveCutoffIso(now));
    }
  });

  it("pages: two full pages then a short page", async () => {
    const base = db.tables.accuracy_disputes;
    for (let i = 1; i <= 5; i++) {
      base.push({
        id: i, result_id: RESULT, instance_id: `i${i}`, side: "master", status: "open", created_at: new Date(Date.now() - i * 60_000).toISOString(),
        raised_by: "Lee", raised_by_user_id: L1, deleted_at: null, category: null, reason: null, stat: "s", player: null, team: null,
        code_time: 1, resolved_by: null, resolved_at: null, resolution_note: null, resolved_master_version: null, deleted_by: null,
      });
    }
    const pages = [];
    for (const page of [1, 2, 3]) {
      const r = await loadDisputes({ session: session(ADMIN), admin: admin(), viewer: { isAdmin: true }, page, pageSize: 2 });
      expect(r.ok).toBe(true);
      if (r.ok) pages.push([r.body.disputes.length, r.body.hasMore]);
    }
    expect(pages).toEqual([[2, true], [2, true], [1, false]]);
  });

  it("checks meta carries video_url and the mapped sport and category", async () => {
    await raise();
    const r = await loadDisputes({ session: session(L1), admin: admin(), viewer: { isAdmin: false } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.body.checks[0]).toMatchObject({ id: 1035, video_url: "https://v/1", sport: "football", category: "specific_stats", analyst_name: "Lee Learner" });
    expect(r.body.disputes[0].check_id).toBe(1035);
  });
});
