// Server-side client for the coding tool API. The base URL comes only from
// CODING_TOOL_BASE_URL (never a NEXT_PUBLIC_ variable).
import type { ApiSession, SessionMeta } from "./types";

/** Coding-tool user id that owns the master ("stats") sessions. */
export const STATS_USER_ID = "pd-stats";

const TIMEOUT_MS = 15000;
const MAX_BODY_BYTES = 8 * 1024 * 1024;

export type CodingToolErrorCode =
  | "not_configured"
  | "invalid_input"
  | "not_found"
  | "http"
  | "too_large"
  | "bad_response"
  | "network";

export class CodingToolError extends Error {
  readonly code: CodingToolErrorCode;
  readonly status?: number;
  constructor(code: CodingToolErrorCode, message: string, status?: number) {
    super(message);
    this.name = "CodingToolError";
    this.code = code;
    this.status = status;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^pd-\d+-\d+$/;
const TOOL_USER_RE = /^[A-Za-z0-9._-]{1,100}$/;

export const isSessionId = (s: unknown): s is string => typeof s === "string" && UUID_RE.test(s);
export const isMatchSlug = (s: unknown): s is string => typeof s === "string" && SLUG_RE.test(s);
export const isToolUserId = (s: unknown): s is string => typeof s === "string" && TOOL_USER_RE.test(s);

export function baseUrl(): string {
  const raw = (process.env.CODING_TOOL_BASE_URL ?? "").trim();
  if (!raw) {
    throw new CodingToolError("not_configured", "CODING_TOOL_BASE_URL is not set on the server.");
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new CodingToolError("not_configured", "CODING_TOOL_BASE_URL is not a valid URL.");
  }
  if (url.protocol !== "https:") {
    throw new CodingToolError("not_configured", "CODING_TOOL_BASE_URL must start with https://.");
  }
  return raw.replace(/\/+$/, "");
}

async function getJson(url: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new CodingToolError("network", "Could not reach the coding tool (network error or timeout).");
  }
  if (res.status === 404) throw new CodingToolError("not_found", "The coding tool has no such session.", 404);
  if (res.status !== 200) {
    throw new CodingToolError("http", `The coding tool answered with status ${res.status}.`, res.status);
  }
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    throw new CodingToolError("too_large", "The coding tool response is too large.");
  }
  const text = await res.text();
  if (text.length > MAX_BODY_BYTES) {
    throw new CodingToolError("too_large", "The coding tool response is too large.");
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new CodingToolError("bad_response", "The coding tool returned invalid JSON.");
  }
}

export async function getSession(id: string): Promise<ApiSession> {
  if (!isSessionId(id)) throw new CodingToolError("invalid_input", "Invalid session id.");
  const data = await getJson(`${baseUrl()}/api/sessions/${encodeURIComponent(id)}`);
  const o = data as Partial<ApiSession> | null;
  if (!o || typeof o !== "object" || !o.session || !Array.isArray(o.events)) {
    throw new CodingToolError("bad_response", "The coding tool session has an unexpected shape.");
  }
  return o as ApiSession;
}

export async function listSessions(opts: { matchSlug: string; userId: string }): Promise<SessionMeta[]> {
  if (!isMatchSlug(opts.matchSlug)) throw new CodingToolError("invalid_input", "Invalid match slug.");
  // The tool requires userId on the list endpoint.
  if (!isToolUserId(opts.userId)) throw new CodingToolError("invalid_input", "Invalid coding tool user id.");
  const q = new URLSearchParams({ matchSlug: opts.matchSlug, userId: opts.userId });
  const data = await getJson(`${baseUrl()}/api/sessions?${q.toString()}`);
  const list = Array.isArray(data)
    ? data
    : data && typeof data === "object" && Array.isArray((data as { sessions?: unknown }).sessions)
      ? (data as { sessions: unknown[] }).sessions
      : null;
  if (!list) throw new CodingToolError("bad_response", "The coding tool session list has an unexpected shape.");
  return list as SessionMeta[];
}

