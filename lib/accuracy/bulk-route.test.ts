// @vitest-environment node
// POST /api/admin/accuracy/bulk with an in-memory fake of the Supabase client.
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const SPORT = "11111111-1111-4111-8111-111111111111";
const ROUND1 = "22222222-2222-4222-8222-222222222221";
const T = [
  "33333333-3333-4333-8333-333333333331",
  "33333333-3333-4333-8333-333333333332",
  "33333333-3333-4333-8333-333333333333",
];
const state = vi.hoisted(() => ({
  role: "admin" as "none" | "learner" | "admin",
  db: {} as Record<string, Row[]>,
  failMasters: false,
  nextId: 1,
}));

function resetDb() {
  state.nextId = 1;
  state.failMasters = false;
  state.db = {
    accuracy_sports: [{ id: SPORT, key: "soccer" }],
    accuracy_rounds: [{ id: ROUND1, name: "Round 1", position: 0 }],
    accuracy_stat_categories: [
      { id: T[0], sport_id: SPORT, name: "Passing", position: 0 },
      { id: T[1], sport_id: SPORT, name: "Offensive", position: 1 },
      { id: T[2], sport_id: SPORT, name: "Defensive", position: 2 },
    ],
    accuracy_items: [],
    accuracy_item_masters: [],
  };
}

function table(name: string) {
  const filters: [string, unknown][] = [];
  let op: "select" | "insert" | "upsert" | "delete" = "select";
  let payload: Row = {};
  let single = false;
  const rows = () => (state.db[name] ??= []).filter((r) => filters.every(([k, v]) => r[k] === v));
  const run = () => {
    if (op === "insert" || op === "upsert") {
      if (name === "accuracy_item_masters" && state.failMasters) {
        return { data: null, error: { message: "boom" } };
      }
      const row = { id: `44444444-4444-4444-8444-${String(state.nextId++).padStart(12, "0")}`, ...payload };
      state.db[name].push(row);
      return { data: row, error: null };
    }
    if (op === "delete") {
      const gone = new Set(rows());
      state.db[name] = state.db[name].filter((r) => !gone.has(r));
      return { data: null, error: null };
    }
    const found = rows();
    return { data: single ? (found[0] ?? null) : found, error: null };
  };
  const q: Record<string, unknown> = {
    select: () => q,
    eq: (k: string, v: unknown) => (filters.push([k, v]), q),
    order: () => q,
    maybeSingle: () => ((single = true), Promise.resolve(run())),
    single: () => ((single = true), Promise.resolve(run())),
    insert: (p: Row) => ((op = "insert"), (payload = p), q),
    upsert: (p: Row) => ((op = "upsert"), (payload = p), q),
    delete: () => ((op = "delete"), q),
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
      Promise.resolve(run()).then(res, rej),
  };
  return q;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({
        data: { user: state.role === "none" ? null : { id: "00000000-0000-4000-8000-000000000001" } },
      }),
    },
    from: () => ({
      select: () => ({
        eq: async () => ({ data: [{ role: state.role === "admin" ? "admin" : "learner" }] }),
      }),
    }),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: table }) }));

import { POST } from "@/app/api/admin/accuracy/bulk/route";

const MASTER = JSON.stringify({
  allStatistics: [{ uid: 1, relativeTime: 5, statTypeCode: "ShortPass", statTypeName: "Short Pass" }],
});

function req(fields: Record<string, string>, file?: string) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  if (file !== undefined) fd.append("file", new File([file], "master.json", { type: "application/json" }));
  return new Request("http://localhost/api/admin/accuracy/bulk", { method: "POST", body: fd });
}

const base = { sport_id: SPORT, kind: "specific_stats", round_id: ROUND1, video_url: "https://v.example/a.mp4" };

describe("POST /api/admin/accuracy/bulk", () => {
  beforeEach(() => {
    state.role = "admin";
    resetDb();
  });

  it("rejects a learner and a signed-out caller without touching the db", async () => {
    for (const role of ["learner", "none"] as const) {
      state.role = role;
      const res = await POST(req(base));
      expect(res.status).toBe(403);
      expect(state.db.accuracy_items).toHaveLength(0);
    }
  });

  it("creates one item per template, named after the round, sharing the video", async () => {
    const res = await POST(req(base));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.created.map((c: { title: string }) => c.title)).toEqual([
      "Round 1 - Passing",
      "Round 1 - Offensive",
      "Round 1 - Defensive",
    ]);
    expect(body.skipped).toEqual([]);
    expect(body.failed).toEqual([]);
    const items = state.db.accuracy_items;
    expect(items).toHaveLength(3);
    expect(items.map((i) => i.category_id)).toEqual(T);
    for (const i of items) {
      expect(i.round_id).toBe(ROUND1);
      expect(i.sport_id).toBe(SPORT);
      expect(i.kind).toBe("specific_stats");
      expect(i.video_url).toBe(base.video_url);
    }
    expect(state.db.accuracy_item_masters).toHaveLength(0);
  });

  it("skips existing combinations on a second run and creates the missing ones", async () => {
    await POST(req(base));
    const again = await (await POST(req(base))).json();
    expect(again.created).toEqual([]);
    expect(again.skipped).toHaveLength(3);
    expect(state.db.accuracy_items).toHaveLength(3);

    state.db.accuracy_items = state.db.accuracy_items.filter((i) => i.category_id !== T[1]);
    const partial = await (await POST(req(base))).json();
    expect(partial.created.map((c: { title: string }) => c.title)).toEqual(["Round 1 - Offensive"]);
    expect(partial.skipped).toHaveLength(2);
    expect(state.db.accuracy_items).toHaveLength(3);
  });

  it("stores the uploaded master for every created item", async () => {
    const res = await POST(req(base, MASTER));
    expect(res.status).toBe(200);
    const masters = state.db.accuracy_item_masters;
    expect(masters).toHaveLength(3);
    expect(new Set(masters.map((m) => m.item_id))).toEqual(
      new Set(state.db.accuracy_items.map((i) => i.id))
    );
    expect(masters.every((m) => m.file_name === "master.json")).toBe(true);
  });

  it("rejects an invalid master before creating anything", async () => {
    const res = await POST(req(base, "not json"));
    expect(res.status).toBe(400);
    expect(state.db.accuracy_items).toHaveLength(0);
  });

  it("creates a new round by name and reuses it by name next time", async () => {
    const fields = { sport_id: SPORT, kind: "specific_stats", round_name: "Round 2" };
    const first = await (await POST(req(fields))).json();
    expect(first.created).toHaveLength(3);
    expect(state.db.accuracy_rounds).toHaveLength(2);
    const second = await (await POST(req({ ...fields, round_name: "round 2" }))).json();
    expect(second.skipped).toHaveLength(3);
    expect(state.db.accuracy_rounds).toHaveLength(2);
  });

  it.each([
    ["golden_accuracy", "Round 1 - Golden game"],
    ["practice", "Round 1 - Practice game"],
  ])("%s creates a single item with no category and skips it on repeat", async (kind, title) => {
    const fields = { ...base, kind };
    const body = await (await POST(req(fields, MASTER))).json();
    expect(body.created.map((c: { title: string }) => c.title)).toEqual([title]);
    expect(state.db.accuracy_items).toHaveLength(1);
    expect(state.db.accuracy_items[0]).toMatchObject({ kind, category_id: null, round_id: null });
    expect(state.db.accuracy_item_masters).toHaveLength(1);
    const again = await (await POST(req(fields))).json();
    expect(again.created).toEqual([]);
    expect(again.skipped).toEqual([title]);
    expect(state.db.accuracy_items).toHaveLength(1);
  });

  it("reports items whose master could not be saved and removes them", async () => {
    state.failMasters = true;
    const body = await (await POST(req(base, MASTER))).json();
    expect(body.created).toEqual([]);
    expect(body.failed).toHaveLength(3);
    expect(state.db.accuracy_items).toHaveLength(0);
  });

  it("rejects a sport with no templates, a bad kind and a missing round", async () => {
    state.db.accuracy_stat_categories = [];
    expect((await POST(req(base))).status).toBe(400);
    resetDb();
    expect((await POST(req({ ...base, kind: "nope" }))).status).toBe(400);
    expect((await POST(req({ sport_id: SPORT, kind: "specific_stats" }))).status).toBe(400);
  });
});
