// Installs a fetch that answers the accuracy routes with the real handlers over a fake database,
// so the page shims can be tested end to end without a network.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { loadCheck } from "../compare-data/load-check";
import { handleCommentsGet, handleCommentsPost, handleDisputePatch, handleDisputePost } from "../disputes/handlers";
import { loadDisputes, loadDisputesForCheck } from "../disputes/load-disputes";
import { handleMasterRegrade, handleMasterSave } from "../masters-handlers";
import { loadPeople } from "../people";
import type { FakeDb } from "./fake-supabase";
import { depsFor, viewerOf } from "./seed";

export type Call = { method: string; url: string; body: any };

export function installFakeServer(db: FakeDb, userId: string) {
  const calls: Call[] = [];
  const overrides: ((c: Call) => Response | null)[] = [];
  const original = globalThis.fetch;
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const method = (init?.method ?? "GET").toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const call: Call = { method, url: url.pathname + url.search, body };
    calls.push(call);
    for (const o of overrides) {
      const r = o(call);
      if (r) return r;
    }
    const deps = depsFor(db, userId) as any;
    const path = url.pathname;
    let m: RegExpExecArray | null;
    if ((m = /^\/api\/accuracy\/checks\/(\d+)$/.exec(path))) {
      const r = await loadCheck({ session: deps.session, admin: deps.admin, viewer: viewerOf(userId), checkNo: Number(m[1]) });
      return r.ok ? json(200, r.body) : json(r.status, { error: r.error });
    }
    if (path === "/api/admin/accuracy/masters/save") {
      const r = await handleMasterSave(deps, body);
      return json(r.status, r.body);
    }
    if (path === "/api/admin/accuracy/masters/regrade") {
      const r = await handleMasterRegrade(deps, body);
      return json(r.status, r.body);
    }
    if (path === "/api/admin/accuracy/people") {
      if (!deps.viewer.isAdmin) return json(403, { error: "Forbidden" });
      return json(200, { people: await loadPeople(deps.admin) });
    }
    if (path === "/api/accuracy/disputes" && method === "GET") {
      if (url.searchParams.has("check_no")) {
        const r = await loadDisputesForCheck({ session: deps.session, checkNo: Number(url.searchParams.get("check_no")), isAdmin: deps.viewer.isAdmin });
        return r.ok ? json(200, { disputes: r.disputes }) : json(500, { error: r.error });
      }
      const r = await loadDisputes({
        session: deps.session,
        admin: deps.admin,
        viewer: deps.viewer,
        archived: url.searchParams.get("archived") === "1",
        page: Number(url.searchParams.get("page") ?? 1),
        pageSize: Number(url.searchParams.get("pageSize") ?? 1000),
      });
      return r.ok ? json(200, r.body) : json(500, { error: r.error });
    }
    if (path === "/api/accuracy/disputes" && method === "POST") {
      const r = await handleDisputePost(deps, body);
      return json(r.status, r.body);
    }
    if ((m = /^\/api\/accuracy\/disputes\/(\d+)$/.exec(path)) && method === "PATCH") {
      const r = await handleDisputePatch(deps, m[1], body);
      return json(r.status, r.body);
    }
    if ((m = /^\/api\/accuracy\/disputes\/(\d+)\/comments$/.exec(path))) {
      const r = method === "GET" ? await handleCommentsGet(deps, m[1]) : await handleCommentsPost(deps, m[1], body);
      return json(r.status, r.body);
    }
    return json(404, { error: `no fake route for ${method} ${path}` });
  }) as typeof fetch;

  return {
    calls,
    /** Answer matching calls with a canned response before the real handlers run. */
    override(fn: (c: Call) => Response | null) {
      overrides.push(fn);
    },
    json,
    restore() {
      globalThis.fetch = original;
    },
  };
}
