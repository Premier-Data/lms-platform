// @vitest-environment node
// Grade route with mocked clients: the stat scope comes from the item's
// category template, so two rounds sharing a template store the same stats,
// and the result records the sport and template used.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const LEARNER = "00000000-0000-4000-8000-000000000002";
const SPORT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TEMPLATE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const STEP_R1 = "11111111-1111-4111-8111-111111111111";
const STEP_R2 = "22222222-2222-4222-8222-222222222222";

const aflText = readFileSync(
  join(process.cwd(), "lib/accuracy/compare/__fixtures__/afl-sample-trimmed.json"),
  "utf8"
);

const db = vi.hoisted(() => ({
  inserted: [] as Record<string, unknown>[],
  templateCodes: [] as string[],
  templateSport: "" as string,
  version: null as number | null,
  versionRow: null as { id: string } | null,
  versionError: null as { message: string } | null,
  matchSlug: null as string | null,
  files: [] as Record<string, unknown>[],
}));

const tool = vi.hoisted(() => ({
  stored: new Map<string, string>(),
  saved: [] as [string, string | null][],
  calls: [] as Record<string, unknown>[],
  result: null as unknown,
}));

vi.mock("@/lib/accuracy/coding-tool/fetch-export", () => ({
  fetchLearnerExport: async (input: Record<string, unknown>) => {
    tool.calls.push(input);
    return tool.result;
  },
}));

vi.mock("@/lib/accuracy/coder-ids", () => ({
  loadCoderIds: async (_admin: unknown, ids: string[]) =>
    new Map(ids.filter((id) => tool.stored.has(id)).map((id) => [id, tool.stored.get(id) as string])),
  setCoderId: async (_admin: unknown, userId: string, codingUserId: string | null) => {
    tool.saved.push([userId, codingUserId]);
    return { ok: true };
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "00000000-0000-4000-8000-000000000001" } } }) },
    from: (table: string) => ({
      select: () => ({
        eq: () =>
          table === "profiles"
            ? { maybeSingle: async () => ({ data: { full_name: "Admin" } }) }
            : Promise.resolve({ data: [{ role: "admin" }] }),
      }),
    }),
  }),
}));

function rows(table: string, stepId: string): Record<string, unknown> | null {
  switch (table) {
    case "path_accuracy_steps":
      return { id: stepId, item_id: `item-${stepId}` };
    case "accuracy_items":
      return { kind: "specific_stats", sport_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", category_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", match_slug: db.matchSlug };
    case "accuracy_item_masters":
      return { file_name: "master.json", master_json: aflText, version: db.version };
    case "accuracy_master_versions":
      return db.versionRow;
    case "accuracy_sports":
      return { key: "aussie_rules" };
    case "accuracy_stat_categories":
      return { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", sport_id: db.templateSport, name: "Scoring", stat_codes: db.templateCodes };
    default:
      return null;
  }
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    auth: { admin: { getUserById: async () => ({ data: { user: { id: "u" } } }) } },
    from: (table: string) => {
      let stepId = "";
      const q = {
        select: () => q,
        eq: (col: string, val: string) => {
          if (table === "path_accuracy_steps" && col === "id") stepId = val;
          return q;
        },
        maybeSingle: async () => ({
          data: rows(table, stepId),
          error: table === "accuracy_master_versions" ? db.versionError : null,
        }),
        insert: (row: Record<string, unknown>) => {
          if (table === "accuracy_results") db.inserted.push(row);
          if (table === "accuracy_result_files") db.files.push(row);
          return { select: () => ({ single: async () => ({ data: { id: "r1", created_at: "now" }, error: null }) }), error: null };
        },
        delete: () => ({ eq: async () => ({}) }),
      };
      return q;
    },
  }),
}));

async function grade(stepId: string) {
  const { POST } = await import("@/app/api/admin/accuracy/grade/route");
  const fd = new FormData();
  fd.append("step_id", stepId);
  fd.append("user_id", LEARNER);
  fd.append("file", new File([aflText], "learner.json", { type: "application/json" }));
  const res = await POST(new Request("http://localhost/api/admin/accuracy/grade", { method: "POST", body: fd }));
  return { res, body: (await res.json()) as { result?: { stats_compared: string[]; master_total: number }; error?: string } };
}

describe("grade route with a category template", () => {
  beforeEach(() => {
    db.inserted = [];
    db.templateSport = SPORT;
    db.templateCodes = ["kickeffective", "Goal"];
    db.version = null;
    db.versionRow = null;
    db.versionError = null;
  });

  it("stores the master version id with the version number", async () => {
    db.version = 3;
    db.versionRow = { id: "vvvvvvvv-vvvv-4vvv-8vvv-vvvvvvvvvvvv" };
    const { res } = await grade(STEP_R1);
    expect(res.status).toBe(200);
    expect(db.inserted[0]).toMatchObject({
      master_version_id: "vvvvvvvv-vvvv-4vvv-8vvv-vvvvvvvvvvvv",
      graded_with_version: 3,
    });
  });

  it("refuses to grade when the current master version row is missing", async () => {
    db.version = 3;
    const { res, body } = await grade(STEP_R1);
    expect(res.status).toBe(409);
    expect(body.error).toMatch(/unavailable/);
    expect(db.inserted).toHaveLength(0);
  });

  it("refuses to grade when the master version lookup fails", async () => {
    db.version = 3;
    db.versionError = { message: "db down" };
    const { res, body } = await grade(STEP_R1);
    expect(res.status).toBe(500);
    expect(body.error).toBe("db down");
    expect(db.inserted).toHaveLength(0);
  });

  it("two rounds sharing a template store identical stats and record sport and template", async () => {
    const a = await grade(STEP_R1);
    const b = await grade(STEP_R2);
    expect(a.res.status).toBe(200);
    expect(b.res.status).toBe(200);
    expect(a.body.result!.stats_compared).toEqual(["kickeffective", "Goal"]);
    expect(b.body.result!.stats_compared).toEqual(a.body.result!.stats_compared);
    expect(db.inserted).toHaveLength(2);
    for (const row of db.inserted) {
      expect(row).toMatchObject({
        stats_compared: ["kickeffective", "Goal"],
        sport_id: SPORT,
        template_id: TEMPLATE,
      });
    }
  });

  it("only the template's events are graded", async () => {
    const { body } = await grade(STEP_R1);
    // 30 kickeffective events plus the Goal events kept in the trimmed fixture.
    expect(body.result!.master_total).toBeGreaterThan(30);
    expect(body.result!.master_total).toBeLessThan(40);
  });

  it("an edited template changes the scope of the next grading only", async () => {
    await grade(STEP_R1);
    db.templateCodes = ["Goal"];
    await grade(STEP_R1);
    expect(db.inserted[0].stats_compared).toEqual(["kickeffective", "Goal"]);
    expect(db.inserted[1].stats_compared).toEqual(["Goal"]);
  });

  it("refuses a template that belongs to another sport", async () => {
    db.templateSport = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const { res, body } = await grade(STEP_R1);
    expect(res.status).toBe(409);
    expect(body.error).toMatch(/different sport/);
    expect(db.inserted).toHaveLength(0);
  });
});

const SESSION = "99999999-9999-4999-8999-999999999999";

async function gradeTool(fields: Record<string, string>) {
  const { POST } = await import("@/app/api/admin/accuracy/grade/route");
  const fd = new FormData();
  fd.append("step_id", STEP_R1);
  fd.append("user_id", LEARNER);
  fd.append("source", "tool");
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  const res = await POST(new Request("http://localhost/api/admin/accuracy/grade", { method: "POST", body: fd }));
  return { res, body: (await res.json()) as { result?: { master_total: number }; error?: string } };
}

describe("grade route with the coding tool as source", () => {
  beforeEach(() => {
    db.inserted = [];
    db.files = [];
    db.templateSport = SPORT;
    db.templateCodes = ["kickeffective", "Goal"];
    db.version = null;
    db.versionRow = null;
    db.versionError = null;
    db.matchSlug = "pd-815-32797";
    tool.stored = new Map();
    tool.saved = [];
    tool.calls = [];
    tool.result = {
      ok: true,
      json: aflText,
      sessionId: SESSION,
      sessionName: "Training",
      userName: "Ann",
      userId: "analyst-1",
      official: true,
      reason: "official",
    };
  });

  it("grades the fetched session with the stored coding id and stores the converted json", async () => {
    tool.stored.set(LEARNER, "analyst-1");
    const { res, body } = await gradeTool({});
    expect(res.status).toBe(200);
    expect(body.result!.master_total).toBeGreaterThan(0);
    expect(tool.calls[0]).toMatchObject({ matchSlug: "pd-815-32797", codingUserId: "analyst-1", sessionId: null, sportKey: "aussie_rules" });
    expect(db.inserted[0]).toMatchObject({ learner_file_name: `api:${SESSION}` });
    expect(db.files[0]).toMatchObject({ learner_json: aflText });
    expect(tool.saved).toHaveLength(0);
  });

  it("saves a typed coding id that differs from the stored one", async () => {
    tool.stored.set(LEARNER, "old-id");
    const { res } = await gradeTool({ coding_user_id: "analyst-1" });
    expect(res.status).toBe(200);
    expect(tool.calls[0]).toMatchObject({ codingUserId: "analyst-1" });
    expect(tool.saved).toEqual([[LEARNER, "analyst-1"]]);
  });

  it("grades a pasted session id without a stored coding id", async () => {
    const { res } = await gradeTool({ session_id: SESSION });
    expect(res.status).toBe(200);
    expect(tool.calls[0]).toMatchObject({ sessionId: SESSION, codingUserId: null });
  });

  it("refuses an item without a match slug", async () => {
    db.matchSlug = null;
    const { res, body } = await gradeTool({ coding_user_id: "analyst-1" });
    expect(res.status).toBe(400);
    expect(body.error).toBe("This item has no match slug");
    expect(tool.calls).toHaveLength(0);
  });

  it("refuses when the learner has no coding id and none was given", async () => {
    const { res, body } = await gradeTool({});
    expect(res.status).toBe(400);
    expect(body.error).toBe("No coding-tool ID stored for this learner");
    expect(db.inserted).toHaveLength(0);
  });

  it("passes the unknown-stat message through and stores nothing", async () => {
    const message =
      "Unknown coding-tool stat combination(s): Wombat Kick (x1), Shot / Teleported (x2). Add them to the mapping in lib/accuracy/coding-tool/stat-map.ts.";
    tool.result = { ok: false, status: 422, error: message };
    const { res, body } = await gradeTool({ coding_user_id: "analyst-1" });
    expect(res.status).toBe(422);
    expect(body.error).toBe(message);
    expect(db.inserted).toHaveLength(0);
    expect(tool.saved).toHaveLength(0);
  });

  it("rejects invalid ids before calling the tool", async () => {
    expect((await gradeTool({ session_id: "../etc" })).res.status).toBe(400);
    expect((await gradeTool({ coding_user_id: "a/b" })).res.status).toBe(400);
    expect(tool.calls).toHaveLength(0);
  });

  it("the file upload path still works and never calls the tool", async () => {
    const { res } = await grade(STEP_R1);
    expect(res.status).toBe(200);
    expect(db.inserted[0]).toMatchObject({ learner_file_name: "learner.json" });
    expect(tool.calls).toHaveLength(0);
  });
});
