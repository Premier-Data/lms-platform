// @vitest-environment node
// The Coder API admin routes over a fake database, with the Coder client mocked. No network.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminClient, makeDb, type FakeDb } from "../test-helpers/fake-supabase";
import type { CoderEvent, CoderFixture } from "./types";

const ITEM = "11111111-1111-4111-8111-111111111111";
const SPORT = "44444444-4444-4444-8444-444444444444";

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDb,
  isAdmin: true,
  saved: [] as Record<string, unknown>[],
  apiError: null as null | { code: string; message: string },
  calls: [] as string[],
  crash: false,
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
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    if (state.crash) throw new Error("boom");
    return adminClient(state.db, { users: {} });
  },
}));
vi.mock("@/lib/accuracy/save-master", () => ({
  saveMaster: async (_a: unknown, input: Record<string, unknown>) => {
    state.saved.push(input);
    return { ok: true };
  },
}));

const fixture: CoderFixture = {
  uid: 35380,
  competitionId: 815,
  competitionName: "Comp",
  sport: "Soccer",
  round: "1",
  date: "01/02/2026",
  time: "10:00",
  homeTeam: "Home FC",
  awayTeam: "Away FC",
  homeScore: 1,
  awayScore: 0,
  eventCount: 3,
  sessionCount: 1,
};
const ev = (over: Partial<CoderEvent>): CoderEvent => ({
  id: "x",
  half: 1,
  clock: 100,
  eventId: "pass",
  label: "Pass",
  team: "home",
  playerNumber: 7,
  playerName: "Sam Seven",
  outcome: null,
  x: 1,
  y: 2,
  ...over,
});
let events: CoderEvent[] = [];

vi.mock("@/lib/accuracy/coder-api/client", async (orig) => {
  const real = await orig<typeof import("./client")>();
  const maybeFail = () => {
    if (state.apiError) throw new real.CoderApiError(state.apiError.code as never, state.apiError.message);
  };
  return {
    ...real,
    listFixtures: async (o: { from: string; to: string; sport?: string }) => {
      const bad = real.checkDateWindow(o.from, o.to);
      if (bad) throw new real.CoderApiError("invalid_input", bad);
      maybeFail();
      state.calls.push(`list:${o.sport ?? ""}`);
      return [fixture];
    },
    getFixture: async () => {
      maybeFail();
      return fixture;
    },
    getAllEvents: async (uid: number) => ({ fixtureUid: uid, session: { id: "sess-1" }, total: events.length, events }),
  };
});

beforeEach(() => {
  state.isAdmin = true;
  state.saved = [];
  state.apiError = null;
  state.calls = [];
  state.crash = false;
  events = [ev({}), ev({ eventId: "tackle", outcome: "Successful", label: "Tackle", clock: 130 }), ev({ team: "unknown" })];
  state.db = makeDb({
    accuracy_items: [{ id: ITEM, sport_id: SPORT, match_slug: null }],
    accuracy_sports: [{ id: SPORT, key: "soccer" }],
    accuracy_item_masters: [],
  });
});

const post = async (body: unknown) => {
  const { POST } = await import("@/app/api/admin/accuracy/masters/coder-fetch/route");
  const res = await POST(new Request("http://localhost/x", { method: "POST", body: JSON.stringify(body) }));
  return { res, body: await res.json() };
};
const getFixtures = async (q: string) => {
  const { GET } = await import("@/app/api/admin/accuracy/coder/fixtures/route");
  const res = await GET(new Request(`http://localhost/x?${q}`));
  return { res, body: await res.json() };
};

describe("GET /api/admin/accuracy/coder/fixtures", () => {
  it("is admin only", async () => {
    state.isAdmin = false;
    expect((await getFixtures("from=2026-01-01&to=2026-01-08")).res.status).toBe(403);
  });
  it("lists fixtures and passes the sport", async () => {
    const { res, body } = await getFixtures("from=2026-01-01&to=2026-01-08&sport=Soccer");
    expect(res.status).toBe(200);
    expect(body.fixtures).toHaveLength(1);
    expect(state.calls).toEqual(["list:Soccer"]);
  });
  it("rejects a window over 31 days and unknown sports with 400", async () => {
    const wide = await getFixtures("from=2026-01-01&to=2026-03-01");
    expect(wide.res.status).toBe(400);
    expect(wide.body.error).toMatch(/31 days/);
    expect((await getFixtures("from=2026-01-01&to=2026-01-08&sport=Cricket")).res.status).toBe(400);
  });
  it("maps API errors to clear statuses", async () => {
    state.apiError = { code: "rate_limited", message: "The Coder API rate limit (120 requests a minute) was reached." };
    const r = await getFixtures("from=2026-01-01&to=2026-01-08");
    expect(r.res.status).toBe(429);
    expect(r.body.error).toMatch(/rate limit/);
    state.apiError = { code: "unauthorized", message: "The Coder API rejected the key (401)." };
    expect((await getFixtures("from=2026-01-01&to=2026-01-08")).res.status).toBe(502);
  });
});

describe("POST /api/admin/accuracy/masters/coder-fetch", () => {
  it("is admin only", async () => {
    state.isAdmin = false;
    expect((await post({ item_id: ITEM, fixture_uid: 35380, mode: "preview" })).res.status).toBe(403);
  });

  it("validates input", async () => {
    expect((await post({ fixture_uid: 1, mode: "preview" })).res.status).toBe(400);
    expect((await post({ item_id: ITEM, fixture_uid: "abc", mode: "preview" })).res.status).toBe(400);
    expect((await post({ item_id: ITEM, fixture_uid: 1, mode: "nope" })).res.status).toBe(400);
    expect((await post({ item_id: "11111111-1111-4111-8111-999999999999", fixture_uid: 1, mode: "preview" })).res.status).toBe(404);
  });

  it("preview reports counts, offsets and the replace state and writes nothing", async () => {
    state.db.tables.accuracy_item_masters = [{ item_id: ITEM, file_name: "old.json" }];
    const { res, body } = await post({ item_id: ITEM, fixture_uid: 35380, mode: "preview" });
    expect(res.status).toBe(200);
    expect(body).toMatchObject({
      mode: "preview",
      events: 2,
      skipped_unknown_team: 1,
      window_lead_seconds: 5,
      will_replace: true,
      current_file: "old.json",
      file_name: "coder-api:35380:sess-1",
      match_slug: "pd-815-35380",
    });
    expect(body.periods).toEqual([{ period: 1, events: 2, offset: 0 }]);
    expect(state.saved).toHaveLength(0);
    expect(state.db.log.some((l) => l.op === "update" || l.op === "insert")).toBe(false);
  });

  it("save with no master writes it with the window marker and links the fixture", async () => {
    const { res, body } = await post({ item_id: ITEM, fixture_uid: 35380, mode: "save" });
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ success: true, file_name: "coder-api:35380:sess-1", note: null });
    expect(state.saved).toHaveLength(1);
    expect(state.saved[0]).toMatchObject({ itemId: ITEM, fileName: "coder-api:35380:sess-1" });
    expect(String(state.saved[0].json)).toContain("__lms_xml_window");
    expect(state.db.tables.accuracy_items[0]).toMatchObject({ fixture_uid: 35380, match_slug: "pd-815-35380" });
  });

  it("save over an existing master is refused (409) without confirm and allowed with it", async () => {
    state.db.tables.accuracy_item_masters = [{ item_id: ITEM, file_name: "old.json" }];
    const refused = await post({ item_id: ITEM, fixture_uid: 35380, mode: "save" });
    expect(refused.res.status).toBe(409);
    expect(refused.body).toMatchObject({ will_replace: true, current_file: "old.json" });
    expect(state.saved).toHaveLength(0);
    const ok = await post({ item_id: ITEM, fixture_uid: 35380, mode: "save", confirm_replace: true });
    expect(ok.res.status).toBe(200);
    expect(state.saved).toHaveLength(1);
  });

  it("still saves the master and says to run migration 014 when fixture_uid is missing", async () => {
    state.db.fail = (table, op, values) =>
      table === "accuracy_items" && op === "update" && values && "fixture_uid" in (values as object)
        ? 'column "fixture_uid" does not exist'
        : null;
    const { res, body } = await post({ item_id: ITEM, fixture_uid: 35380, mode: "save" });
    expect(res.status).toBe(200);
    expect(body.note).toMatch(/migration 014/);
    expect(state.saved).toHaveLength(1);
    expect(state.db.tables.accuracy_items[0].match_slug).toBe("pd-815-35380");
  });

  it("surfaces API 404 and 429 and unknown stats without saving", async () => {
    state.apiError = { code: "not_found", message: "The Coder API has no such fixture (404)." };
    expect((await post({ item_id: ITEM, fixture_uid: 1, mode: "save" })).res.status).toBe(404);
    state.apiError = { code: "rate_limited", message: "rate limit" };
    expect((await post({ item_id: ITEM, fixture_uid: 1, mode: "save" })).res.status).toBe(429);
    state.apiError = null;
    events = [ev({ eventId: "wombat", label: "Wombat Kick", outcome: "Lost" })];
    const r = await post({ item_id: ITEM, fixture_uid: 1, mode: "save" });
    expect(r.res.status).toBe(422);
    expect(r.body.error).toContain("Wombat Kick / Lost (x1)");
    expect(state.saved).toHaveLength(0);
  });

  it("preview returns the unknown-stat and API errors to the client with their message", async () => {
    events = [ev({ eventId: "wombat", label: "Wombat Kick", outcome: "Lost" })];
    const r = await post({ item_id: ITEM, fixture_uid: 1, mode: "preview" });
    expect(r.res.status).toBe(422);
    expect(r.body.error).toContain("Wombat Kick / Lost (x1)");
    state.apiError = { code: "unauthorized", message: "The Coder API rejected the key (401)." };
    const u = await post({ item_id: ITEM, fixture_uid: 1, mode: "preview" });
    expect(u.res.status).toBe(502);
    expect(u.body.error).toContain("401");
    state.apiError = { code: "not_configured", message: "CODER_API_KEY is not set on the server." };
    const n = await post({ item_id: ITEM, fixture_uid: 1, mode: "preview" });
    expect(n.res.status).toBe(503);
    expect(n.body.error).toContain("CODER_API_KEY");
  });
  it("answers an unexpected server failure with a JSON error, not an empty response", async () => {
    state.crash = true;
    const r = await post({ item_id: ITEM, fixture_uid: 1, mode: "preview" });
    expect(r.res.status).toBe(500);
    expect(typeof r.body.error).toBe("string");
  });
  it("422 when the session has no events", async () => {
    events = [];
    expect((await post({ item_id: ITEM, fixture_uid: 1, mode: "preview" })).res.status).toBe(422);
  });
});
