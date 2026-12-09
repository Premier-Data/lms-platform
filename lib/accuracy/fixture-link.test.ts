// @vitest-environment node
// Fixture ID on accuracy items: the match slug is derived through a mocked Coder API. No network.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminClient, makeDb, type FakeDb } from "./test-helpers/fake-supabase";
import { fixtureUidFromSlug } from "./coder-api/file-name";
import type { CoderFixture } from "./coder-api/types";

const ITEM = "11111111-1111-4111-8111-111111111111";
const SPORT = "44444444-4444-4444-8444-444444444444";
const ADMIN_ID = "00000000-0000-4000-8000-000000000001";

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDb,
  isAdmin: true,
  apiError: null as null | { code: string; message: string },
  fixtures: {} as Record<number, unknown>,
  lookups: [] as number[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: ADMIN_ID } } }) },
    from: (table: string) => ({
      select: () => ({
        eq: () =>
          table === "profiles"
            ? { maybeSingle: async () => ({ data: { full_name: "Admin" } }) }
            : Promise.resolve({ data: [{ role: state.isAdmin ? "admin" : "learner" }] }),
      }),
    }),
  }),
}));
vi.mock("@/lib/accuracy/auth", async () => {
  const { NextResponse } = await import("next/server");
  return {
    requireAdmin: async () =>
      state.isAdmin
        ? { viewer: { userId: ADMIN_ID, isAdmin: true, fullName: "Admin", email: null } }
        : { response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) },
  };
});
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => adminClient(state.db, { users: {} }) }));
vi.mock("@/lib/accuracy/coder-api/client", async (orig) => {
  const real = await orig<typeof import("./coder-api/client")>();
  return {
    ...real,
    getFixture: async (uid: number) => {
      state.lookups.push(uid);
      if (state.apiError) throw new real.CoderApiError(state.apiError.code as never, state.apiError.message);
      const f = state.fixtures[uid];
      if (!f) throw new real.CoderApiError("not_found", "not found", 404);
      return f as CoderFixture;
    },
  };
});

const fixture = (uid: number, competitionId: number): CoderFixture => ({
  uid,
  competitionId,
  competitionName: "Comp",
  sport: "Soccer",
  round: "1",
  date: "01/02/2026",
  time: "10:00",
  homeTeam: "Home FC",
  awayTeam: "Away FC",
  homeScore: null,
  awayScore: null,
  eventCount: 0,
  sessionCount: 1,
});

const baseBody = { kind: "practice", sport_id: SPORT, title: "Game" };

beforeEach(() => {
  state.isAdmin = true;
  state.apiError = null;
  state.lookups = [];
  state.fixtures = { 32797: fixture(32797, 815), 35371: fixture(35371, 900) };
  state.db = makeDb({
    accuracy_items: [{ id: ITEM, kind: "practice", sport_id: SPORT, title: "Game", match_slug: "pd-815-32797" }],
    accuracy_sports: [{ id: SPORT, key: "soccer" }],
    accuracy_item_masters: [],
    path_accuracy_steps: [],
  });
});

const send = async (method: "POST" | "PUT", body: unknown) => {
  const mod = await import("@/app/api/admin/accuracy/items/route");
  const res = await mod[method](new Request("http://localhost/x", { method, body: JSON.stringify(body) }));
  return { res, body: await res.json() };
};
const lookup = async (uid: string) => {
  const { GET } = await import("@/app/api/admin/accuracy/coder/fixture/route");
  const res = await GET(new Request(`http://localhost/x?uid=${uid}`));
  return { res, body: await res.json() };
};
const missingFixtureColumn = (table: string, op: string, values?: unknown, cols?: string) => {
  if (table !== "accuracy_items") return null;
  const touches = op === "select" ? (cols ?? "").includes("fixture_uid") : !!values && "fixture_uid" in (values as object);
  return touches ? 'column "fixture_uid" does not exist' : null;
};

describe("deriving match_slug from the fixture ID", () => {
  it("creates an item with fixture_uid and the slug from the API competition", async () => {
    const { res, body } = await send("POST", { ...baseBody, fixture_uid: "35371" });
    expect(res.status).toBe(200);
    expect(body.fixture).toMatchObject({ uid: 35371, homeTeam: "Home FC", awayTeam: "Away FC", competitionName: "Comp", date: "01/02/2026" });
    expect(body.warning).toBeNull();
    expect(state.db.tables.accuracy_items[1]).toMatchObject({ fixture_uid: 35371, match_slug: "pd-900-35371" });
  });

  it("ignores a typed match_slug: the derived one wins", async () => {
    const { res } = await send("POST", { ...baseBody, fixture_uid: 35371, match_slug: "pd-1-2" });
    expect(res.status).toBe(200);
    expect(state.db.tables.accuracy_items[1].match_slug).toBe("pd-900-35371");
  });

  it("updates an item to a new fixture and rewrites the slug", async () => {
    const { res } = await send("PUT", { ...baseBody, id: ITEM, fixture_uid: 35371 });
    expect(res.status).toBe(200);
    expect(state.db.tables.accuracy_items[0]).toMatchObject({ fixture_uid: 35371, match_slug: "pd-900-35371" });
  });

  it("does not call the API or touch the slug when the form sends no fixture_uid", async () => {
    const { res } = await send("PUT", { ...baseBody, id: ITEM, title: "Renamed" });
    expect(res.status).toBe(200);
    expect(state.lookups).toEqual([]);
    expect(state.db.tables.accuracy_items[0]).toMatchObject({ title: "Renamed", match_slug: "pd-815-32797" });
  });

  it("clears the slug when the fixture ID is cleared", async () => {
    await send("PUT", { ...baseBody, id: ITEM, fixture_uid: null });
    expect(state.db.tables.accuracy_items[0]).toMatchObject({ fixture_uid: null, match_slug: null });
  });

  it("is admin only", async () => {
    state.isAdmin = false;
    expect((await send("POST", { ...baseBody, fixture_uid: 32797 })).res.status).toBe(403);
    expect((await lookup("32797")).res.status).toBe(403);
  });
});

describe("rejecting an invalid or unknown fixture ID", () => {
  it.each(["abc", "0", "-5", "12.5", "99999999999"])("rejects %s without saving", async (bad) => {
    const { res } = await send("POST", { ...baseBody, fixture_uid: bad });
    expect(res.status).toBe(400);
    expect(state.db.tables.accuracy_items).toHaveLength(1);
    expect(state.lookups).toEqual([]);
  });

  it("rejects a fixture the Coder API does not know", async () => {
    const { res, body } = await send("POST", { ...baseBody, fixture_uid: 11111 });
    expect(res.status).toBe(422);
    expect(body.error).toMatch(/No fixture with ID 11111/);
    expect(state.db.tables.accuracy_items).toHaveLength(1);
    const put = await send("PUT", { ...baseBody, id: ITEM, fixture_uid: 11111 });
    expect(put.res.status).toBe(422);
    expect(state.db.tables.accuracy_items[0].match_slug).toBe("pd-815-32797");
  });

  it("the lookup route returns the fixture, 400 for a bad ID and 404 for an unknown one", async () => {
    const ok = await lookup("32797");
    expect(ok.res.status).toBe(200);
    expect(ok.body.fixture).toMatchObject({ uid: 32797, homeTeam: "Home FC" });
    expect(JSON.stringify(ok.body)).not.toMatch(/key/i);
    expect((await lookup("abc")).res.status).toBe(400);
    expect((await lookup("0")).res.status).toBe(400);
    expect((await lookup("424242")).res.status).toBe(404);
  });
});

describe("Coder API unreachable or not configured", () => {
  it("saves the fixture ID with a warning and leaves the slug empty", async () => {
    state.apiError = { code: "not_configured", message: "CODER_API_KEY is not set on the server." };
    const { res, body } = await send("POST", { ...baseBody, fixture_uid: 35371 });
    expect(res.status).toBe(200);
    expect(body.warning).toMatch(/could not be checked/);
    expect(state.db.tables.accuracy_items[1].fixture_uid).toBe(35371);
    expect(state.db.tables.accuracy_items[1].match_slug ?? null).toBeNull();
    expect((await lookup("35371")).res.status).toBe(502);
  });

  it("drops a slug that belongs to another fixture when the API is down", async () => {
    state.apiError = { code: "network", message: "down" };
    await send("PUT", { ...baseBody, id: ITEM, fixture_uid: 35371 });
    expect(state.db.tables.accuracy_items[0]).toMatchObject({ fixture_uid: 35371, match_slug: null });
  });

  it("derives the missing slug later, when the slug is first needed", async () => {
    const { resolveMatchSlug } = await import("./fixture-link");
    state.db.tables.accuracy_items[0] = { id: ITEM, match_slug: null, fixture_uid: 35371 };
    const slug = await resolveMatchSlug(adminClient(state.db, { users: {} }) as never, ITEM);
    expect(slug).toBe("pd-900-35371");
    expect(state.db.tables.accuracy_items[0].match_slug).toBe("pd-900-35371");
  });

  it("returns null when the slug cannot be derived yet", async () => {
    const { resolveMatchSlug } = await import("./fixture-link");
    state.apiError = { code: "network", message: "down" };
    state.db.tables.accuracy_items[0] = { id: ITEM, match_slug: null, fixture_uid: 35371 };
    expect(await resolveMatchSlug(adminClient(state.db, { users: {} }) as never, ITEM)).toBeNull();
  });
});

describe("back-filling fixture_uid from an existing slug", () => {
  it("takes the last number of the slug", () => {
    expect(fixtureUidFromSlug("pd-815-32797")).toBe(32797);
    expect(fixtureUidFromSlug(" pd-1-2 ")).toBe(2);
    expect(fixtureUidFromSlug("pd-815")).toBeNull();
    expect(fixtureUidFromSlug("pd-815-0")).toBeNull();
    expect(fixtureUidFromSlug(null)).toBeNull();
  });

  it("loadItems shows the parsed fixture ID for an item with only a slug", async () => {
    const { loadItems } = await import("./admin-data");
    const items = await loadItems(adminClient(state.db, { users: {} }) as never);
    expect(items[0]).toMatchObject({ match_slug: "pd-815-32797", fixture_uid: 32797 });
  });

  it("an item with a stored fixture_uid keeps it", async () => {
    const { loadItems } = await import("./admin-data");
    state.db.tables.accuracy_items[0].fixture_uid = 35371;
    const items = await loadItems(adminClient(state.db, { users: {} }) as never);
    expect(items[0].fixture_uid).toBe(35371);
  });
});

describe("before migration 014 (no fixture_uid column)", () => {
  beforeEach(() => {
    state.db.fail = missingFixtureColumn;
  });

  it("loadItems falls back to the slug and still shows the fixture ID", async () => {
    const { loadItems } = await import("./admin-data");
    const items = await loadItems(adminClient(state.db, { users: {} }) as never);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ match_slug: "pd-815-32797", fixture_uid: 32797 });
  });

  it("creates the item with the derived slug only and tells the admin to run 014", async () => {
    const { res, body } = await send("POST", { ...baseBody, fixture_uid: 35371 });
    expect(res.status).toBe(200);
    expect(body.warning).toMatch(/migration 014/);
    const row = state.db.tables.accuracy_items[1];
    expect(row.match_slug).toBe("pd-900-35371");
    expect("fixture_uid" in row).toBe(false);
  });

  it("updates the item with the derived slug only", async () => {
    const { res, body } = await send("PUT", { ...baseBody, id: ITEM, fixture_uid: 35371 });
    expect(res.status).toBe(200);
    expect(body.warning).toMatch(/migration 014/);
    expect(state.db.tables.accuracy_items[0].match_slug).toBe("pd-900-35371");
  });

  it("an edit that does not change the fixture still works", async () => {
    const { res, body } = await send("PUT", { ...baseBody, id: ITEM, title: "Renamed" });
    expect(res.status).toBe(200);
    expect(body.warning).toBeNull();
    expect(state.db.tables.accuracy_items[0].title).toBe("Renamed");
  });
});
