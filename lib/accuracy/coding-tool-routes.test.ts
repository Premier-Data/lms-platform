// @vitest-environment node
// The coding tool routes (session preview, master fetch, coder ids, name match) over a fake
// database, with the coding tool client mocked. No network.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminClient, makeDb, type FakeDb } from "./test-helpers/fake-supabase";
import type { ApiSession, SessionMeta } from "./coding-tool/types";

const ADMIN = "00000000-0000-4000-8000-000000000001";
const LEARNER = "00000000-0000-4000-8000-000000000002";
const LEARNER2 = "00000000-0000-4000-8000-000000000003";
const ITEM = "11111111-1111-4111-8111-111111111111";
const STEP = "22222222-2222-4222-8222-222222222222";
const PATH = "33333333-3333-4333-8333-333333333333";
const SPORT = "44444444-4444-4444-8444-444444444444";
const S_OFFICIAL = "55555555-5555-4555-8555-555555555555";
const S_LATEST = "66666666-6666-4666-8666-666666666666";
const S_STATS = "77777777-7777-4777-8777-777777777777";
const SLUG = "pd-815-32797";

const FIX = join(process.cwd(), "lib/accuracy/compare/__fixtures__");
const apiFixture = (): ApiSession =>
  JSON.parse(readFileSync(join(FIX, "pd-815-32797-api-session.json"), "utf8").replace(/^\uFEFF/, ""));

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDb,
  isAdmin: true,
  sessions: [] as SessionMeta[],
  api: null as unknown,
  listCalls: [] as { matchSlug: string; userId: string }[],
  saved: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/accuracy/auth", async () => {
  const { NextResponse } = await import("next/server");
  return {
    requireAdmin: async () =>
      state.isAdmin
        ? { viewer: { userId: "00000000-0000-4000-8000-000000000001", isAdmin: true, fullName: "Admin", email: null } }
        : { response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) },
  };
});
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => adminClient(state.db, { users: {} }) }));
vi.mock("@/lib/accuracy/coding-tool/client", async (orig) => {
  const real = await orig<typeof import("./coding-tool/client")>();
  return {
    ...real,
    listSessions: async (opts: { matchSlug: string; userId: string }) => {
      state.listCalls.push(opts);
      return state.sessions.filter((s) => s.userId === opts.userId);
    },
    getSession: async (id: string) => {
      const s = state.api as ApiSession;
      if (!s || s.session.id !== id) throw new real.CodingToolError("not_found", "The coding tool has no such session.", 404);
      return s;
    },
  };
});
vi.mock("@/lib/accuracy/save-master", () => ({
  saveMaster: async (_admin: unknown, input: Record<string, unknown>) => {
    state.saved.push(input);
    return { ok: true };
  },
}));

const meta = (over: Partial<SessionMeta>): SessionMeta => ({
  id: S_OFFICIAL,
  matchSlug: SLUG,
  userId: "analyst-1",
  userName: "Ann Analyst",
  kind: "training",
  official: false,
  updatedAt: "2026-01-01T00:00:00Z",
  eventCount: 775,
  ...over,
});
function apiAs(over: Partial<SessionMeta>): ApiSession {
  const s = apiFixture();
  s.session = { ...s.session, ...meta(over) };
  return s;
}

beforeEach(() => {
  state.isAdmin = true;
  state.listCalls = [];
  state.saved = [];
  state.api = null;
  state.sessions = [
    meta({ id: S_OFFICIAL, official: true, updatedAt: "2026-01-01T00:00:00Z" }),
    meta({ id: S_LATEST, official: false, updatedAt: "2026-02-01T00:00:00Z" }),
    meta({ id: S_STATS, userId: "pd-stats", userName: "Stats", kind: "stats" }),
  ];
  state.db = makeDb({
    accuracy_items: [{ id: ITEM, sport_id: SPORT, match_slug: SLUG }],
    accuracy_sports: [{ id: SPORT, key: "soccer" }],
    path_accuracy_steps: [{ id: STEP, item_id: ITEM, path_id: PATH }],
    accuracy_coder_ids: [{ user_id: LEARNER, coding_tool_user_id: "analyst-1" }],
    learning_path_assignments: [
      { path_id: PATH, user_id: LEARNER },
      { path_id: PATH, user_id: LEARNER2 },
    ],
    profiles: [
      { id: LEARNER, full_name: "Ann Analyst" },
      { id: LEARNER2, full_name: "Bob Coder" },
    ],
  });
});

describe("GET /api/admin/accuracy/coding-sessions", () => {
  const get = async (q: string) => {
    const { GET } = await import("@/app/api/admin/accuracy/coding-sessions/route");
    const res = await GET(new Request(`http://localhost/api/admin/accuracy/coding-sessions?${q}`));
    return { res, body: await res.json() };
  };

  it("resolves the item slug and stored coder id and says which session is used", async () => {
    const { res, body } = await get(`step_id=${STEP}&user_id=${LEARNER}`);
    expect(res.status).toBe(200);
    expect(state.listCalls).toEqual([{ matchSlug: SLUG, userId: "analyst-1" }]);
    expect(body.sessions.map((s: { id: string }) => s.id)).toEqual([S_OFFICIAL, S_LATEST]);
    expect(body.picked).toEqual({ id: S_OFFICIAL, reason: "official" });
  });

  it("accepts match_slug and coding_user_id directly", async () => {
    const { res, body } = await get(`match_slug=${SLUG}&coding_user_id=nobody`);
    expect(res.status).toBe(200);
    expect(body.picked).toBeNull();
  });

  it("validates every parameter before calling the tool", async () => {
    expect((await get(`match_slug=../x&coding_user_id=a`)).res.status).toBe(400);
    expect((await get(`match_slug=${SLUG}&coding_user_id=a%2Fb`)).res.status).toBe(400);
    expect((await get(`step_id=nope&user_id=${LEARNER}`)).res.status).toBe(400);
    expect((await get(`step_id=${STEP}&user_id=${LEARNER2}`)).body.error).toBe("No coding-tool ID stored for this learner");
    expect(state.listCalls).toHaveLength(0);
  });

  it("is admin only", async () => {
    state.isAdmin = false;
    expect((await get(`match_slug=${SLUG}&coding_user_id=a`)).res.status).toBe(403);
  });
});

describe("POST /api/admin/accuracy/masters/fetch", () => {
  const post = async (body: unknown) => {
    const { POST } = await import("@/app/api/admin/accuracy/masters/fetch/route");
    const res = await POST(
      new Request("http://localhost/api/admin/accuracy/masters/fetch", { method: "POST", body: JSON.stringify(body) })
    );
    return { res, body: await res.json() };
  };

  it("fetches the latest stats session and saves it as the master", async () => {
    state.api = apiAs({ id: S_STATS, userId: "pd-stats", kind: "stats" });
    const { res, body } = await post({ item_id: ITEM });
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ success: true, file_name: `api:${S_STATS}` });
    expect(body.stats.length).toBeGreaterThan(0);
    expect(state.listCalls).toEqual([{ matchSlug: SLUG, userId: "pd-stats" }]);
    expect(state.saved[0]).toMatchObject({ itemId: ITEM, fileName: `api:${S_STATS}`, userId: ADMIN });
  });

  it("refuses to replace an existing master without confirm_replace, and replaces with it", async () => {
    state.api = apiAs({ id: S_STATS, userId: "pd-stats", kind: "stats" });
    state.db.tables.accuracy_item_masters = [{ item_id: ITEM, file_name: "old-master.json" }];
    const refused = await post({ item_id: ITEM });
    expect(refused.res.status).toBe(409);
    expect(refused.body).toMatchObject({ will_replace: true, current_file: "old-master.json" });
    expect(state.saved).toHaveLength(0);
    const ok = await post({ item_id: ITEM, confirm_replace: true });
    expect(ok.res.status).toBe(200);
    expect(state.saved).toHaveLength(1);
  });

  it("stores a supplied slug on the item after saving", async () => {
    state.db.tables.accuracy_items[0].match_slug = null;
    state.sessions = [meta({ id: S_STATS, matchSlug: "pd-1-2", userId: "pd-stats", kind: "stats" })];
    state.api = apiAs({ id: S_STATS, matchSlug: "pd-1-2", userId: "pd-stats", kind: "stats" });
    const { res } = await post({ item_id: ITEM, match_slug: "pd-1-2" });
    expect(res.status).toBe(200);
    expect(state.db.tables.accuracy_items[0].match_slug).toBe("pd-1-2");
  });

  it("fails with 422 naming the unknown stats and saves nothing", async () => {
    const api = apiAs({ id: S_STATS, userId: "pd-stats", kind: "stats" });
    api.events[0] = { ...api.events[0], eventId: "wombat_kick", eventLabel: "Wombat Kick", outcome: undefined };
    state.api = api;
    const { res, body } = await post({ item_id: ITEM });
    expect(res.status).toBe(422);
    expect(body.error).toContain("Wombat Kick (x1)");
    expect(state.saved).toHaveLength(0);
  });

  it("404 for an unknown item, 400 without a slug, 404 without a stats session", async () => {
    expect((await post({ item_id: STEP })).res.status).toBe(404);
    state.db.tables.accuracy_items[0].match_slug = null;
    expect((await post({ item_id: ITEM })).body.error).toBe("This item has no match slug");
    state.sessions = [];
    expect((await post({ item_id: ITEM, match_slug: SLUG })).res.status).toBe(404);
    expect((await post({ item_id: ITEM, match_slug: "pd-1" })).res.status).toBe(400);
    expect(state.saved).toHaveLength(0);
  });
});

describe("PUT /api/admin/accuracy/coder-ids", () => {
  const put = async (body: unknown) => {
    const { PUT } = await import("@/app/api/admin/accuracy/coder-ids/route");
    const res = await PUT(
      new Request("http://localhost/api/admin/accuracy/coder-ids", { method: "PUT", body: JSON.stringify(body) })
    );
    return { res, body: await res.json() };
  };

  it("saves and clears an id and validates input", async () => {
    expect((await put({ user_id: LEARNER2, coding_tool_user_id: "bob-1" })).res.status).toBe(200);
    expect(state.db.tables.accuracy_coder_ids.find((r) => r.user_id === LEARNER2)?.coding_tool_user_id).toBe("bob-1");
    expect((await put({ user_id: LEARNER2, coding_tool_user_id: "" })).res.status).toBe(200);
    expect(state.db.tables.accuracy_coder_ids.some((r) => r.user_id === LEARNER2)).toBe(false);
    expect((await put({ user_id: "x", coding_tool_user_id: "a" })).res.status).toBe(400);
    expect((await put({ user_id: LEARNER2, coding_tool_user_id: "a b" })).res.status).toBe(400);
  });
});

describe("POST /api/admin/accuracy/coding-sessions/match", () => {
  const post = async (body: unknown) => {
    const { POST } = await import("@/app/api/admin/accuracy/coding-sessions/match/route");
    const res = await POST(
      new Request("http://localhost/api/admin/accuracy/coding-sessions/match", { method: "POST", body: JSON.stringify(body) })
    );
    return { res, body: await res.json() };
  };

  it("matches by stored id, by exact name, and reports no session", async () => {
    state.db.tables.accuracy_coder_ids = [];
    state.sessions.push(meta({ id: "88888888-8888-4888-8888-888888888888", userId: "bob-x", userName: "Bob Coder" }));
    const { res, body } = await post({ step_id: STEP, coding_user_ids: ["analyst-1", "bob-x", "ghost"] });
    expect(res.status).toBe(200);
    const by = Object.fromEntries(body.results.map((r: { input: string }) => [r.input, r]));
    expect(by["analyst-1"]).toMatchObject({ matchKind: "name", learnerId: LEARNER, sessionId: S_OFFICIAL });
    expect(by["bob-x"]).toMatchObject({ matchKind: "name", learnerId: LEARNER2 });
    expect(by["ghost"]).toMatchObject({ matchKind: "none", learnerId: null, sessionId: null });
  });

  it("uses the stored coder id first and accepts a session id", async () => {
    state.api = apiAs({ id: S_LATEST });
    const { body } = await post({ step_id: STEP, coding_user_ids: [S_LATEST] });
    expect(body.results[0]).toMatchObject({ matchKind: "id", learnerId: LEARNER, sessionId: S_LATEST, codingUserId: "analyst-1" });
  });

  it("limits the list and validates ids", async () => {
    expect((await post({ step_id: STEP, coding_user_ids: [] })).res.status).toBe(400);
    expect((await post({ step_id: STEP, coding_user_ids: Array.from({ length: 51 }, (_, i) => `u${i}`) })).res.status).toBe(400);
    expect((await post({ step_id: STEP, coding_user_ids: ["a/b"] })).res.status).toBe(400);
  });
});