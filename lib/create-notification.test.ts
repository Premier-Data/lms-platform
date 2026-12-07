import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ error: null as { message: string } | null, throws: false, rows: [] as unknown[] }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    if (state.throws) throw new Error("no key");
    return {
      from: () => ({
        insert: async (rows: unknown[]) => {
          state.rows = rows;
          return { error: state.error };
        },
      }),
    };
  },
}));

import { createNotifications } from "./create-notification";

beforeEach(() => {
  state.error = null;
  state.throws = false;
  state.rows = [];
});

describe("createNotifications", () => {
  it("returns ok for an empty list without touching the database", async () => {
    expect(await createNotifications([])).toEqual({ ok: true });
  });
  it("returns ok and inserts rows with a null link by default", async () => {
    const r = await createNotifications([{ userId: "u", title: "t", message: "m" }]);
    expect(r).toEqual({ ok: true });
    expect(state.rows).toEqual([{ user_id: "u", title: "t", message: "m", link: null }]);
  });
  it("returns ok false with the error on an insert error", async () => {
    state.error = { message: "boom" };
    expect(await createNotifications([{ userId: "u", title: "t", message: "m" }])).toEqual({ ok: false, error: "boom" });
  });
  it("never throws", async () => {
    state.throws = true;
    const r = await createNotifications([{ userId: "u", title: "t", message: "m" }]);
    expect(r.ok).toBe(false);
  });
  it("keeps the old call shape (result ignored)", async () => {
    await createNotifications([{ userId: "u", title: "t", message: "m", link: "/x" }]);
    expect(state.rows).toHaveLength(1);
  });
});