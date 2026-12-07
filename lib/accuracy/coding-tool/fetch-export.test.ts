// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { CodingToolError } from "./client";
import { fetchLearnerExport, fetchMasterExport, type ToolDeps } from "./fetch-export";
import type { ApiSession, SessionMeta } from "./types";

const FIX = join(__dirname, "..", "compare", "__fixtures__");
const api = (): ApiSession => JSON.parse(readFileSync(join(FIX, "pd-815-32797-api-session.json"), "utf8").replace(/^\uFEFF/, ""));
const SLUG = "pd-815-32797";
const meta = (over: Partial<SessionMeta>): SessionMeta => ({
  id: "11111111-1111-4111-8111-111111111111",
  matchSlug: SLUG,
  userId: "analyst-1",
  userName: "Ann Analyst",
  kind: "training",
  official: true,
  updatedAt: "2026-01-01T00:00:00Z",
  eventCount: 775,
  ...over,
});
function deps(session: ApiSession, list: SessionMeta[]): ToolDeps & { list: ReturnType<typeof vi.fn>; get: ReturnType<typeof vi.fn> } {
  const get = vi.fn(async () => session);
  const listFn = vi.fn(async () => list);
  return { getSession: get, listSessions: listFn, list: listFn, get };
}
const withSession = (over: Record<string, unknown>): ApiSession => {
  const s = api();
  s.session = { ...s.session, ...over } as ApiSession["session"];
  return s;
};

describe("fetchLearnerExport", () => {
  it("picks the official session of the coder, converts and validates it", async () => {
    const m = meta({});
    const d = deps(withSession({ id: m.id, matchSlug: SLUG, userId: "analyst-1", kind: "training", official: true }), [m]);
    const r = await fetchLearnerExport({ matchSlug: SLUG, codingUserId: "analyst-1", sportKey: "soccer" }, d);
    expect(r).toMatchObject({ ok: true, sessionId: m.id, userId: "analyst-1", official: true, reason: "official" });
    expect(d.list).toHaveBeenCalledWith({ matchSlug: SLUG, userId: "analyst-1" });
    expect(d.get).toHaveBeenCalledWith(m.id);
    if (r.ok) expect(JSON.parse(r.json).allStatistics.length).toBe(777);
  });

  it("returns 404 when the analyst has no session for the match", async () => {
    const d = deps(api(), []);
    expect(await fetchLearnerExport({ matchSlug: SLUG, codingUserId: "analyst-1" }, d)).toEqual({
      ok: false,
      status: 404,
      error: `No session from this analyst for ${SLUG}`,
    });
    expect(d.get).not.toHaveBeenCalled();
  });

  it("uses a given session id and checks its match and kind", async () => {
    const id = "22222222-2222-4222-8222-222222222222";
    const ok = await fetchLearnerExport(
      { matchSlug: SLUG, sessionId: id, sportKey: "soccer" },
      deps(withSession({ id, matchSlug: SLUG, kind: "training" }), [])
    );
    expect(ok).toMatchObject({ ok: true, sessionId: id, reason: "session" });
    const other = await fetchLearnerExport({ matchSlug: SLUG, sessionId: id }, deps(withSession({ id, matchSlug: "pd-1-2" }), []));
    expect(other).toMatchObject({ ok: false, status: 422 });
    const stats = await fetchLearnerExport({ matchSlug: SLUG, sessionId: id }, deps(withSession({ id, matchSlug: SLUG, kind: "stats" }), []));
    expect(stats).toMatchObject({ ok: false, status: 422 });
  });

  it("fails with the full missing-combination message and returns no json", async () => {
    const s = withSession({ matchSlug: SLUG, kind: "training" });
    s.events[0] = { ...s.events[0], eventId: "wombat_kick", eventLabel: "Wombat Kick", outcome: undefined };
    const r = await fetchLearnerExport({ matchSlug: SLUG, sessionId: "33333333-3333-4333-8333-333333333333", sportKey: "soccer" }, deps(s, []));
    expect(r).toMatchObject({ ok: false, status: 422 });
    expect(!r.ok && r.error).toContain("Unknown coding-tool stat combination(s): Wombat Kick (x1)");
    expect("json" in r).toBe(false);
  });

  it("maps tool errors: network to 502, missing session to 404", async () => {
    const down: ToolDeps = {
      getSession: async () => {
        throw new CodingToolError("network", "Could not reach the coding tool (network error or timeout).");
      },
      listSessions: async () => {
        throw new CodingToolError("http", "The coding tool answered with status 500.", 500);
      },
    };
    expect(await fetchLearnerExport({ matchSlug: SLUG, codingUserId: "a" }, down)).toMatchObject({ ok: false, status: 502 });
    const gone: ToolDeps = {
      ...down,
      getSession: async () => {
        throw new CodingToolError("not_found", "The coding tool has no such session.", 404);
      },
    };
    expect(await fetchLearnerExport({ matchSlug: SLUG, sessionId: "33333333-3333-4333-8333-333333333333" }, gone)).toMatchObject({ ok: false, status: 404 });
  });

  it("needs a coding id or a session id", async () => {
    expect(await fetchLearnerExport({ matchSlug: SLUG }, deps(api(), []))).toMatchObject({ ok: false, status: 400 });
  });
});

describe("fetchMasterExport", () => {
  it("lists the pd-stats user and converts the latest stats session", async () => {
    const m = meta({ id: "44444444-4444-4444-8444-444444444444", userId: "pd-stats", kind: "stats" });
    const d = deps(withSession({ id: m.id, matchSlug: SLUG, userId: "pd-stats", kind: "stats" }), [m]);
    const r = await fetchMasterExport({ matchSlug: SLUG, sportKey: "soccer" }, d);
    expect(r).toMatchObject({ ok: true, sessionId: m.id, reason: "latest" });
    expect(d.list).toHaveBeenCalledWith({ matchSlug: SLUG, userId: "pd-stats" });
  });

  it("404 when there is no stats session; 422 for a non-stats session id", async () => {
    expect(await fetchMasterExport({ matchSlug: SLUG }, deps(api(), []))).toMatchObject({ ok: false, status: 404 });
    const id = "55555555-5555-4555-8555-555555555555";
    expect(await fetchMasterExport({ matchSlug: SLUG, sessionId: id }, deps(withSession({ id, matchSlug: SLUG, kind: "training" }), []))).toMatchObject({ ok: false, status: 422 });
  });
});