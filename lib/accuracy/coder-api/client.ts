// Server-side client for the Premier Data Coder read-only API. Never import this from a
// client component: the key comes only from CODER_API_KEY and must stay on the server.
import type { CoderEvent, CoderEventsAll, CoderEventsPage, CoderFixture } from "./types";

const TIMEOUT_MS = 20000;
const MAX_BODY_BYTES = 16 * 1024 * 1024;
const PAGE_LIMIT = 1000;
const MAX_PAGES = 50;
/** The API allows 120 requests a minute; stay a little under it. */
const MAX_PER_MINUTE = 110;
export const MAX_WINDOW_DAYS = 31;

export type CoderApiErrorCode =
  | "not_configured"
  | "invalid_input"
  | "unauthorized"
  | "bad_request"
  | "not_found"
  | "rate_limited"
  | "http"
  | "too_large"
  | "bad_response"
  | "network";

export class CoderApiError extends Error {
  readonly code: CoderApiErrorCode;
  readonly status?: number;
  constructor(code: CoderApiErrorCode, message: string, status?: number) {
    super(message);
    this.name = "CoderApiError";
    this.code = code;
    this.status = status;
  }
}

/** HTTP status an LMS route should answer with for a client error. */
export function httpStatusFor(e: CoderApiError): number {
  switch (e.code) {
    case "invalid_input":
    case "bad_request":
      return 400;
    case "not_found":
      return 404;
    case "rate_limited":
      return 429;
    case "not_configured":
      return 503;
    default:
      return 502;
  }
}

function config(): { base: string; key: string } {
  const raw = (process.env.CODER_API_BASE_URL ?? "").trim();
  const key = (process.env.CODER_API_KEY ?? "").trim();
  if (!raw) throw new CoderApiError("not_configured", "CODER_API_BASE_URL is not set on the server.");
  if (!key) throw new CoderApiError("not_configured", "CODER_API_KEY is not set on the server.");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new CoderApiError("not_configured", "CODER_API_BASE_URL is not a valid URL.");
  }
  if (url.protocol !== "https:") {
    throw new CoderApiError("not_configured", "CODER_API_BASE_URL must start with https://.");
  }
  return { base: raw.replace(/\/+$/, ""), key };
}

// Sliding one-minute window of request start times.
let sent: number[] = [];
export function resetThrottleForTests() {
  sent = [];
}
async function throttle() {
  for (;;) {
    const now = Date.now();
    sent = sent.filter((t) => now - t < 60_000);
    if (sent.length < MAX_PER_MINUTE) {
      sent.push(now);
      return;
    }
    const wait = 60_000 - (now - sent[0]) + 50;
    await new Promise((r) => setTimeout(r, wait));
  }
}

function apiMessage(data: unknown): string | null {
  const m = data && typeof data === "object" ? (data as { error?: unknown }).error : null;
  return typeof m === "string" && m.trim() ? m.trim().slice(0, 300) : null;
}

async function getJson(path: string, query?: Record<string, string>): Promise<unknown> {
  const { base, key } = config();
  const qs = query ? `?${new URLSearchParams(query).toString()}` : "";
  const scrub = (s: string) => s.split(key).join("[key]");
  await throttle();
  let res: Response;
  try {
    res = await fetch(`${base}/api/external${path}${qs}`, {
      cache: "no-store",
      headers: { Accept: "application/json", Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new CoderApiError("network", "Could not reach the Coder API (network error or timeout).");
  }
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    throw new CoderApiError("too_large", "The Coder API response is too large.");
  }
  const text = await res.text().catch(() => "");
  if (text.length > MAX_BODY_BYTES) throw new CoderApiError("too_large", "The Coder API response is too large.");
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text.replace(/^\uFEFF/, "")) : null;
  } catch {
    data = null;
  }
  if (res.status === 401) {
    throw new CoderApiError("unauthorized", "The Coder API rejected the key (401). Check CODER_API_KEY on the server.", 401);
  }
  if (res.status === 400) {
    const m = apiMessage(data);
    throw new CoderApiError("bad_request", m ? `The Coder API rejected the request: ${scrub(m)}` : "The Coder API rejected the request (400).", 400);
  }
  if (res.status === 404) {
    throw new CoderApiError("not_found", "The Coder API has no such fixture (404).", 404);
  }
  if (res.status === 429) {
    throw new CoderApiError("rate_limited", "The Coder API rate limit (120 requests a minute) was reached. Try again in a minute.", 429);
  }
  if (res.status !== 200) {
    throw new CoderApiError("http", `The Coder API answered with status ${res.status}.`, res.status);
  }
  if (data === null) throw new CoderApiError("bad_response", "The Coder API returned invalid JSON.");
  return data;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
function dayNumber(s: string): number | null {
  const m = DATE_RE.exec(s);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return t / 86_400_000;
}

/** `to` is the day AFTER the last day wanted. Returns an error message, or null when the window is fine. */
export function checkDateWindow(from: string, to: string): string | null {
  const a = dayNumber(from);
  const b = dayNumber(to);
  if (a === null || b === null) return "Dates must be real dates written as YYYY-MM-DD.";
  if (b <= a) return "The end date must be after the start date.";
  if (b - a > MAX_WINDOW_DAYS) return `The date range can be at most ${MAX_WINDOW_DAYS} days.`;
  return null;
}

export const isFixtureUid = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;

export async function listFixtures(opts: { from: string; to: string; sport?: string }): Promise<CoderFixture[]> {
  const bad = checkDateWindow(opts.from, opts.to);
  if (bad) throw new CoderApiError("invalid_input", bad);
  const q: Record<string, string> = { from: opts.from, to: opts.to };
  if (opts.sport) q.sport = opts.sport;
  const data = (await getJson("/fixtures", q)) as { fixtures?: unknown } | null;
  if (!data || !Array.isArray(data.fixtures)) {
    throw new CoderApiError("bad_response", "The Coder API fixture list has an unexpected shape.");
  }
  return data.fixtures as CoderFixture[];
}

export async function getFixture(uid: number): Promise<CoderFixture> {
  if (!isFixtureUid(uid)) throw new CoderApiError("invalid_input", "The fixture ID must be a positive whole number.");
  const data = (await getJson(`/fixtures/${uid}`)) as { fixture?: unknown } | null;
  if (!data || typeof data.fixture !== "object" || data.fixture === null) {
    throw new CoderApiError("bad_response", "The Coder API fixture has an unexpected shape.");
  }
  return data.fixture as CoderFixture;
}

/** Every event of the fixture's default session, paged until the offset reaches `total`. */
export async function getAllEvents(uid: number): Promise<CoderEventsAll> {
  if (!isFixtureUid(uid)) throw new CoderApiError("invalid_input", "The fixture ID must be a positive whole number.");
  const events: CoderEvent[] = [];
  let first: CoderEventsPage | null = null;
  let offset = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const data = (await getJson(`/fixtures/${uid}/events`, {
      offset: String(offset),
      limit: String(PAGE_LIMIT),
    })) as Partial<CoderEventsPage> | null;
    if (!data || !data.session || typeof data.session.id !== "string" || !Array.isArray(data.events) || typeof data.total !== "number") {
      throw new CoderApiError("bad_response", "The Coder API events response has an unexpected shape.");
    }
    if (first && data.session.id !== first.session.id) {
      throw new CoderApiError("bad_response", "The Coder API changed session while paging. Try again.");
    }
    first ??= data as CoderEventsPage;
    events.push(...data.events);
    offset += data.events.length;
    if (data.events.length === 0 && offset < data.total) {
      throw new CoderApiError("bad_response", "The Coder API returned an empty events page before the total was reached.");
    }
    if (offset >= data.total) {
      return { fixtureUid: uid, session: first.session, total: data.total, events };
    }
  }
  throw new CoderApiError("too_large", "The fixture has more events than can be fetched in one go.");
}
