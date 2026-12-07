// @vitest-environment node
// POST /api/admin/accuracy/masters/import with an in-memory fake of the Supabase client.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
type Row = Record<string, unknown>;
const A = "55555555-5555-4555-8555-555555555551";
const B = "55555555-5555-4555-8555-555555555552";
const C = "55555555-5555-4555-8555-555555555553";
const D = "55555555-5555-4555-8555-555555555554";
const E = "55555555-5555-4555-8555-555555555555";
const state = vi.hoisted(() => ({
  role: "admin" as "none" | "learner" | "admin",
  db: {} as Record<string, Row[]>,
  failItem: null as string | null,
  writes: 0,
}));
function resetDb() {
  state.failItem = null;
  state.writes = 0;
  // None of these checks has a match_slug: nothing is matched by id, uid or file name.
  state.db = {
    accuracy_items: [A, B, C, D].map((id) => ({ id, title: `Check ${id.slice(-1)}` })),
    accuracy_item_masters: [{ item_id: B, file_name: "old.json", master_json: "OLD" }],
  };
}
function table(name: string) {
  const filters: [string, (v: unknown) => boolean][] = [];
  let payload: Row | null = null;
  const rows = () => (state.db[name] ??= []).filter((r) => filters.every(([k, f]) => f(r[k])));
  const run = () => {
    if (payload) {
      if (name === "accuracy_item_masters" && payload.item_id === state.failItem) {
        return { data: null, error: { message: "boom" } };
      }
      state.writes++;
      const list = (state.db[name] ??= []);
      const i = list.findIndex((r) => r.item_id === payload!.item_id);
      if (i >= 0) list[i] = { ...list[i], ...payload };
      else list.push(payload);
      return { data: null, error: null };
    }
    return { data: rows(), error: null };
  };
  const q: Record<string, unknown> = {
    select: () => q,
    eq: (k: string, v: unknown) => (filters.push([k, (x) => x === v]), q),
    in: (k: string, vs: unknown[]) => (filters.push([k, (x) => vs.includes(x)]), q),
    upsert: (p: Row) => ((payload = p), q),
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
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
        eq: () =>
          Object.assign(Promise.resolve({ data: [{ role: state.role === "admin" ? "admin" : "learner" }] }), {
            maybeSingle: async () => ({ data: { full_name: "Admin" } }),
          }),
      }),
    }),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: table }) }));
import { POST } from "@/app/api/admin/accuracy/masters/import/route";
const VALID = readFileSync("lib/accuracy/compare/__fixtures__/pd-815-32797-export.json", "utf8");
type RowIn = { itemId: string; fileName: string; text: string; confirmReplace?: boolean };
const post = (mode: string, rows: RowIn[]) =>
  POST(
    new Request("http://localhost/api/admin/accuracy/masters/import", {
      method: "POST",
      body: JSON.stringify({ mode, rows }),
    })
  );
const masterOf = (id: string) => state.db.accuracy_item_masters.find((m) => m.item_id === id);
const statuses = (b: { rows: { status: string }[] }) => b.rows.map((r) => r.status);
describe("POST /api/admin/accuracy/masters/import", () => {
  beforeEach(() => {
    state.role = "admin";
    resetDb();
  });
  it("rejects a learner (403) and a signed-out caller (401)", async () => {
    const rows = [{ itemId: A, fileName: "a.json", text: VALID }];
    state.role = "learner";
    expect((await post("save", rows)).status).toBe(403);
    state.role = "none";
    expect((await post("save", rows)).status).toBe(401);
    expect(state.writes).toBe(0);
  });
  it("saves a row to the check it was entered on, whatever the file name or ids say", async () => {
    // The file says pd-815-32797 and the file name says pd-1-1, the check has no slug at all.
    const body = await (await post("save", [{ itemId: C, fileName: "pd-1-1.json", text: VALID }])).json();
    expect(statuses(body)).toEqual(["saved"]);
    expect(masterOf(C)?.file_name).toBe("pd-1-1.json");
    expect(masterOf(A)).toBeUndefined();
  });
  it("check mode reports each row and writes nothing", async () => {
    const body = await (
      await post("check", [
        { itemId: A, fileName: "a.json", text: VALID },
        { itemId: B, fileName: "b.json", text: VALID },
        { itemId: C, fileName: "c.json", text: "{oops" },
      ])
    ).json();
    expect(statuses(body)).toEqual(["valid", "will_replace", "invalid"]);
    expect(body.rows[1].currentFile).toBe("old.json");
    expect(body.rows[2].reason).toContain("not valid JSON");
    expect(state.writes).toBe(0);
  });
  it("multi-row save: valid saves, invalid writes nothing, existing master needs a confirm, a failed save does not stop the rest", async () => {
    state.failItem = D;
    const body = await (
      await post("save", [
        { itemId: A, fileName: "a.json", text: VALID }, // valid, no master
        { itemId: C, fileName: "c.json", text: "{oops" }, // invalid
        { itemId: B, fileName: "b.json", text: VALID }, // has a master, not confirmed
        { itemId: D, fileName: "d.json", text: VALID }, // save fails
        { itemId: E, fileName: "e.json", text: VALID }, // check does not exist
      ])
    ).json();
    expect(statuses(body)).toEqual(["saved", "invalid", "will_replace", "failed", "invalid"]);
    expect(body.rows[3].reason).toBe("boom");
    expect(masterOf(A)?.file_name).toBe("a.json");
    expect(masterOf(C)).toBeUndefined();
    expect(masterOf(B)?.master_json).toBe("OLD");
    expect(masterOf(D)).toBeUndefined();
    expect(masterOf(E)).toBeUndefined();
    expect(state.writes).toBe(1);
  });
  it("replaces an existing master only for the row that confirmed it", async () => {
    const body = await (
      await post("save", [{ itemId: B, fileName: "b.json", text: VALID, confirmReplace: true }])
    ).json();
    expect(statuses(body)).toEqual(["saved"]);
    expect(masterOf(B)?.master_json).not.toBe("OLD");
    expect(masterOf(B)?.file_name).toBe("b.json");
  });
  it("returns 400 for a bad body", async () => {
    expect((await post("nope", [{ itemId: A, fileName: "a", text: VALID }])).status).toBe(400);
    expect((await post("save", [])).status).toBe(400);
    expect((await post("save", [{ itemId: "x", fileName: "a", text: VALID }])).status).toBe(400);
  });
});
