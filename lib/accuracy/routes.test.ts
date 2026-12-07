// @vitest-environment node
// Admin-only guard for every accuracy and learning-path write route. The
// Supabase clients are mocked: the user client answers the role lookup and the
// service-role client must never be queried for a non-admin caller.
import { beforeEach, describe, expect, it, vi } from "vitest";

type Role = "none" | "learner" | "admin";
const state = vi.hoisted(() => ({ role: "none" as Role, adminQueries: 0 }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({
        data: { user: state.role === "none" ? null : { id: "00000000-0000-4000-8000-000000000001" } },
      }),
    },
    from: (table: string) => ({
      select: () => ({
        eq: () =>
          table === "profiles"
            ? { maybeSingle: async () => ({ data: { full_name: "Test" } }) }
            : Promise.resolve({ data: [{ role: state.role === "admin" ? "admin" : "learner" }] }),
      }),
    }),
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () =>
    new Proxy(
      {},
      {
        get() {
          state.adminQueries += 1;
          throw new Error("service-role client must not be queried");
        },
      }
    ),
}));

type Handler = (request: Request) => Promise<Response>;
type Call = { path: string; method: "GET" | "POST" | "PUT" | "DELETE"; invalid: number | null };

// invalid = status expected for an admin sending an empty or invalid request
// (null = not checked, because the handler queries the database first).
const CALLS: Call[] = [
  { path: "@/app/api/admin/accuracy/items/route", method: "GET", invalid: null },
  { path: "@/app/api/admin/accuracy/items/route", method: "POST", invalid: 400 },
  { path: "@/app/api/admin/accuracy/items/route", method: "PUT", invalid: 400 },
  { path: "@/app/api/admin/accuracy/items/route", method: "DELETE", invalid: 400 },
  { path: "@/app/api/admin/accuracy/bulk/route", method: "POST", invalid: 400 },
  { path: "@/app/api/admin/accuracy/rounds/route", method: "GET", invalid: null },
  { path: "@/app/api/admin/accuracy/rounds/route", method: "POST", invalid: 400 },
  { path: "@/app/api/admin/accuracy/rounds/route", method: "PUT", invalid: 400 },
  { path: "@/app/api/admin/accuracy/rounds/route", method: "DELETE", invalid: 400 },
  { path: "@/app/api/admin/accuracy/sports/route", method: "GET", invalid: null },
  { path: "@/app/api/admin/accuracy/sports/route", method: "POST", invalid: 400 },
  { path: "@/app/api/admin/accuracy/sports/route", method: "PUT", invalid: 400 },
  { path: "@/app/api/admin/accuracy/templates/route", method: "POST", invalid: 400 },
  { path: "@/app/api/admin/accuracy/templates/route", method: "PUT", invalid: 400 },
  { path: "@/app/api/admin/accuracy/templates/route", method: "DELETE", invalid: 400 },
  { path: "@/app/api/admin/accuracy/sport-stats/route", method: "GET", invalid: 400 },
  { path: "@/app/api/admin/accuracy/grade/route", method: "POST", invalid: 400 },
  { path: "@/app/api/admin/accuracy/results/route", method: "GET", invalid: 400 },
  { path: "@/app/api/admin/accuracy/results/route", method: "DELETE", invalid: 400 },
  { path: "@/app/api/admin/accuracy/signoff/route", method: "POST", invalid: 400 },
  { path: "@/app/api/admin/accuracy/stats-from-json/route", method: "POST", invalid: 400 },
  { path: "@/app/api/admin/learning-paths/route", method: "GET", invalid: null },
  { path: "@/app/api/admin/learning-paths/route", method: "POST", invalid: 400 },
  { path: "@/app/api/admin/learning-paths/route", method: "PUT", invalid: 400 },
  { path: "@/app/api/admin/learning-paths/route", method: "DELETE", invalid: 400 },
];

// Vite needs static import paths, so resolve the modules through a switch.
async function load(path: string): Promise<Partial<Record<Call["method"], Handler>>> {
  switch (path) {
    case "@/app/api/admin/accuracy/items/route":
      return import("@/app/api/admin/accuracy/items/route");
    case "@/app/api/admin/accuracy/bulk/route":
      return import("@/app/api/admin/accuracy/bulk/route");
    case "@/app/api/admin/accuracy/rounds/route":
      return import("@/app/api/admin/accuracy/rounds/route");
    case "@/app/api/admin/accuracy/sports/route":
      return import("@/app/api/admin/accuracy/sports/route");
    case "@/app/api/admin/accuracy/templates/route":
      return import("@/app/api/admin/accuracy/templates/route");
    case "@/app/api/admin/accuracy/sport-stats/route":
      return import("@/app/api/admin/accuracy/sport-stats/route");
    case "@/app/api/admin/accuracy/grade/route":
      return import("@/app/api/admin/accuracy/grade/route");
    case "@/app/api/admin/accuracy/results/route":
      return import("@/app/api/admin/accuracy/results/route");
    case "@/app/api/admin/accuracy/signoff/route":
      return import("@/app/api/admin/accuracy/signoff/route");
    case "@/app/api/admin/accuracy/stats-from-json/route":
      return import("@/app/api/admin/accuracy/stats-from-json/route");
    default:
      return import("@/app/api/admin/learning-paths/route");
  }
}

function request(method: Call["method"]): Request {
  const init: RequestInit = { method };
  if (method === "POST" || method === "PUT") {
    init.headers = { "Content-Type": "application/json" };
    init.body = "{}";
  }
  return new Request("http://localhost/api/test", init);
}

describe("admin route guards", () => {
  beforeEach(() => {
    state.role = "none";
    state.adminQueries = 0;
  });

  for (const c of CALLS) {
    const name = `${c.method} ${c.path.replace("@/app/api/", "")}`;

    it(`${name} rejects a signed-out caller`, async () => {
      const handler = (await load(c.path))[c.method] as Handler;
      state.role = "none";
      const res = await handler(request(c.method));
      expect(res.status).toBe(c.path.endsWith("/grade/route") ? 401 : 403);
      expect(state.adminQueries).toBe(0);
    });

    it(`${name} rejects a learner`, async () => {
      const handler = (await load(c.path))[c.method] as Handler;
      state.role = "learner";
      const res = await handler(request(c.method));
      expect(res.status).toBe(403);
      expect(state.adminQueries).toBe(0);
    });

    if (c.invalid !== null) {
      it(`${name} lets an admin through to validation`, async () => {
        const handler = (await load(c.path))[c.method] as Handler;
        state.role = "admin";
        const res = await handler(request(c.method));
        expect(res.status).toBe(c.invalid);
      });
    }
  }
});
