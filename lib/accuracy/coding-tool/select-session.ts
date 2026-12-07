// Choosing which coding-tool session to grade.
import { STATS_USER_ID } from "./client";
import type { SessionMeta } from "./types";

export type PickResult =
  | { ok: true; session: SessionMeta; reason: "official" | "latest" }
  | { ok: false; error: "none" };

/** Most recent updatedAt first; equal times fall back to id so the pick is stable. */
function newest(a: SessionMeta, b: SessionMeta): number {
  const ta = Date.parse(a.updatedAt) || 0;
  const tb = Date.parse(b.updatedAt) || 0;
  if (ta !== tb) return tb - ta;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** A learner's session for one match: the single official one, else the latest. */
export function pickSession(sessions: SessionMeta[], opts: { userId: string; matchSlug: string }): PickResult {
  const own = sessions.filter(
    (s) => s.kind !== "stats" && s.userId === opts.userId && s.matchSlug === opts.matchSlug
  );
  if (own.length === 0) return { ok: false, error: "none" };
  const official = own.filter((s) => s.official);
  if (official.length === 1) return { ok: true, session: official[0], reason: "official" };
  return { ok: true, session: [...own].sort(newest)[0], reason: "latest" };
}

/** The master ("stats") session of a match. Several: the latest. */
export function pickStatsSession(sessions: SessionMeta[]): PickResult {
  const stats = sessions.filter((s) => s.kind === "stats" && s.userId === STATS_USER_ID);
  if (stats.length === 0) return { ok: false, error: "none" };
  return { ok: true, session: [...stats].sort(newest)[0], reason: "latest" };
}
