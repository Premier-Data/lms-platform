// @vitest-environment node
// Results route: the dispute count shown before a delete, and the count reported after it.
import { beforeEach, describe, expect, it, vi } from "vitest";

const RESULT = "11111111-1111-4111-8111-111111111111";
const db = vi.hoisted(() => ({ disputes: 0, countError: null as { message: string } | null, deleted: [] as string[] }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "00000000-0000-4000-8000-000000000001" } } }) },
    from: () => ({ select: () => ({ eq: async () => ({ data: [{ role: "admin" }] }) }) }),
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: async () => ({ count: db.disputes, error: table === "accuracy_disputes" ? db.countError : null }),
      }),
      delete: () => ({
        eq: async (_c: string, id: string) => {
          db.deleted.push(id);
          return { error: null };
        },
      }),
    }),
  }),
}));

describe("results route disputes", () => {
  beforeEach(() => {
    db.disputes = 0;
    db.countError = null;
    db.deleted = [];
  });

  it("GET disputes_for returns how many disputes a delete would remove", async () => {
    db.disputes = 3;
    const { GET } = await import("@/app/api/admin/accuracy/results/route");
    const res = await GET(new Request(`http://localhost/api/admin/accuracy/results?disputes_for=${RESULT}`));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ disputes: 3 });
  });

  it("GET disputes_for rejects a bad id and reports a database error", async () => {
    const { GET } = await import("@/app/api/admin/accuracy/results/route");
    expect((await GET(new Request("http://localhost/x?disputes_for=nope"))).status).toBe(400);
    db.countError = { message: "db down" };
    expect((await GET(new Request(`http://localhost/x?disputes_for=${RESULT}`))).status).toBe(500);
  });

  it("DELETE reports the disputes removed with the attempt", async () => {
    db.disputes = 2;
    const { DELETE } = await import("@/app/api/admin/accuracy/results/route");
    const res = await DELETE(new Request(`http://localhost/x?id=${RESULT}`, { method: "DELETE" }));
    expect(await res.json()).toEqual({ success: true, disputesRemoved: 2 });
    expect(db.deleted).toEqual([RESULT]);
  });

  it("the delete prompts exist in both languages with the same placeholders", async () => {
    const en = (await import("../../messages/en.json")).default.accuracySteps as Record<string, string>;
    const vi2 = (await import("../../messages/vi.json")).default.accuracySteps as Record<string, string>;
    for (const k of ["deleteAttempt", "deleteAttemptWithDisputes", "deleteFailed"]) {
      expect(en[k]).toBeTruthy();
      expect(vi2[k]).toBeTruthy();
    }
    expect(en.deleteAttemptWithDisputes).toContain("{count");
    expect(vi2.deleteAttemptWithDisputes).toContain("{count");
  });
});
