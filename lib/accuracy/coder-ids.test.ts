// @vitest-environment node
import { describe, expect, it } from "vitest";
import { adminClient, makeDb } from "./test-helpers/fake-supabase";
import { loadCoderIds, setCoderId } from "./coder-ids";

const U1 = "00000000-0000-4000-8000-000000000001";
const U2 = "00000000-0000-4000-8000-000000000002";

describe("coder ids", () => {
  it("saves, reads, replaces and clears an id", async () => {
    const db = makeDb({ accuracy_coder_ids: [] });
    const admin = adminClient(db);
    expect(await setCoderId(admin, U1, "analyst-1")).toEqual({ ok: true });
    expect((await loadCoderIds(admin, [U1, U2])).get(U1)).toBe("analyst-1");
    expect(await setCoderId(admin, U1, "analyst-2")).toEqual({ ok: true });
    expect(db.tables.accuracy_coder_ids).toHaveLength(1);
    expect((await loadCoderIds(admin, [U1])).get(U1)).toBe("analyst-2");
    expect(await setCoderId(admin, U1, null)).toEqual({ ok: true });
    expect((await loadCoderIds(admin, [U1])).size).toBe(0);
  });

  it("rejects an invalid id without touching the table", async () => {
    const db = makeDb({ accuracy_coder_ids: [] });
    const r = await setCoderId(adminClient(db), U1, "../x y");
    expect(r).toMatchObject({ ok: false, status: 400 });
    expect(db.log).toHaveLength(0);
  });

  it("reports a clear error when another learner already uses the id", async () => {
    const db = makeDb({ accuracy_coder_ids: [] });
    db.fail = (table, op) => (table === "accuracy_coder_ids" && op === "insert" ? "duplicate key value violates unique constraint" : null);
    const r = await setCoderId(adminClient(db), U1, "analyst-1");
    expect(r).toEqual({ ok: false, error: "That coding tool ID is already used by another learner", status: 409 });
  });

  it("reads as empty when the table is missing", async () => {
    const db = makeDb({});
    db.fail = () => 'relation "public.accuracy_coder_ids" does not exist';
    expect((await loadCoderIds(adminClient(db), [U1])).size).toBe(0);
  });
});