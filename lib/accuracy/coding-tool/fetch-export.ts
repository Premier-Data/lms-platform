// Fetch a session from the coding tool and convert it to the export JSON the grader reads.
// Errors come back as values, never thrown, so routes can pass the message through.
import { parseMasterJson } from "../master-json";
import { CodingToolError, STATS_USER_ID, getSession, listSessions } from "./client";
import { pickSession, pickStatsSession } from "./select-session";
import { sessionToExportJson } from "./to-export";
import type { ApiSession, SessionMeta } from "./types";

export type ToolDeps = {
  getSession: (id: string) => Promise<ApiSession>;
  listSessions: (opts: { matchSlug: string; userId: string }) => Promise<SessionMeta[]>;
};
const defaultDeps: ToolDeps = { getSession, listSessions };

export type FetchedExport = {
  ok: true;
  json: string;
  sessionId: string;
  sessionName: string | null;
  userName: string | null;
  userId: string;
  official: boolean;
  reason: "official" | "latest" | "session";
};
export type FetchFailure = { ok: false; status: number; error: string };
export type FetchResult = FetchedExport | FetchFailure;

export function toolFailure(e: unknown): FetchFailure {
  if (e instanceof CodingToolError) {
    const status = e.code === "not_found" ? 404 : e.code === "invalid_input" ? 400 : e.code === "not_configured" ? 500 : 502;
    return { ok: false, status, error: e.message };
  }
  return { ok: false, status: 502, error: "The coding tool request failed." };
}

async function convert(
  api: ApiSession,
  sportKey: string | null,
  reason: FetchedExport["reason"]
): Promise<FetchResult> {
  const converted = sessionToExportJson(api);
  if (!converted.ok) return { ok: false, status: 422, error: converted.message };
  // Same validation as an uploaded file.
  const parsed = parseMasterJson(converted.json, sportKey);
  if (!parsed.ok) return { ok: false, status: 422, error: parsed.error };
  const s = api.session;
  return {
    ok: true,
    json: parsed.json,
    sessionId: s.id,
    sessionName: s.name ?? null,
    userName: s.userName ?? null,
    userId: s.userId,
    official: !!s.official,
    reason,
  };
}

/** A learner's session for a match: the given session id, else the official/latest one of the coder. */
export async function fetchLearnerExport(
  input: { matchSlug: string; codingUserId?: string | null; sessionId?: string | null; sportKey?: string | null },
  deps: ToolDeps = defaultDeps
): Promise<FetchResult> {
  try {
    let id = input.sessionId ?? null;
    let reason: FetchedExport["reason"] = "session";
    if (!id) {
      if (!input.codingUserId) return { ok: false, status: 400, error: "No coding-tool ID given" };
      const list = await deps.listSessions({ matchSlug: input.matchSlug, userId: input.codingUserId });
      const pick = pickSession(list, { userId: input.codingUserId, matchSlug: input.matchSlug });
      if (!pick.ok) {
        return { ok: false, status: 404, error: `No session from this analyst for ${input.matchSlug}` };
      }
      id = pick.session.id;
      reason = pick.reason;
    }
    const api = await deps.getSession(id);
    if (api.session.matchSlug !== input.matchSlug) {
      return {
        ok: false,
        status: 422,
        error: `That session is for ${api.session.matchSlug}, not ${input.matchSlug}`,
      };
    }
    if (api.session.kind === "stats") {
      return { ok: false, status: 422, error: "That is a master (stats) session, not a learner session" };
    }
    return await convert(api, input.sportKey ?? null, reason);
  } catch (e) {
    return toolFailure(e);
  }
}

/** The master ("stats") session of a match: the given session id, else the latest stats session. */
export async function fetchMasterExport(
  input: { matchSlug: string; sessionId?: string | null; sportKey?: string | null },
  deps: ToolDeps = defaultDeps
): Promise<FetchResult> {
  try {
    let id = input.sessionId ?? null;
    let reason: FetchedExport["reason"] = "session";
    if (!id) {
      const list = await deps.listSessions({ matchSlug: input.matchSlug, userId: STATS_USER_ID });
      const pick = pickStatsSession(list);
      if (!pick.ok) return { ok: false, status: 404, error: `No master (stats) session for ${input.matchSlug} in the old coding tool. If this match is coded in Premier Data Coder, use "Fetch master from Premier Data Coder" below.` };
      id = pick.session.id;
      reason = pick.reason;
    }
    const api = await deps.getSession(id);
    if (api.session.matchSlug !== input.matchSlug) {
      return {
        ok: false,
        status: 422,
        error: `That session is for ${api.session.matchSlug}, not ${input.matchSlug}`,
      };
    }
    if (api.session.kind !== "stats") {
      return { ok: false, status: 422, error: "That is not a master (stats) session" };
    }
    return await convert(api, input.sportKey ?? null, reason);
  } catch (e) {
    return toolFailure(e);
  }
}