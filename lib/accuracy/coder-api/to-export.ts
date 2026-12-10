// Converts a Coder API fixture session to the report JSON the grading engine reads
// (allStatistics + allParticipants, see compare/json-adapter.ts).
//
// Timing (decision 3): the API clock is the action moment, a SportsCode XML window runs from
// action - 5 s to action + 5 s. So relativeTime = max(0, round(clock) - 5) and the caller stores the
// result with the XML window marker on. Periods (decision 4): the clock has been continuous across
// halves, so no offset is added, unless a later period restarts below the end of the previous one.
import { IGNORED_EVENT_IDS, lookupStat, statKey } from "../coding-tool/stat-map";
import type { CoderEvent } from "./types";

/** Seconds between the action and the start of its XML window. */
export const WINDOW_LEAD_SECONDS = 5;

export type CoderConvertInput = {
  fixture: { uid: number; homeTeam: string; awayTeam: string };
  sessionId: string;
  events: CoderEvent[];
};

export type CoderConvertInfo = {
  /** Rows written to allStatistics. */
  events: number;
  byCode: Record<string, number>;
  /** Events of an `unknown` team, left out. */
  skippedUnknownTeam: number;
  /** Per period: events and the offset added because its clock restarted (0 when none). */
  periods: { period: number; events: number; offset: number }[];
};

export type CoderConvertResult =
  | { ok: true; json: string; info: CoderConvertInfo }
  | { ok: false; missing: { eventId: string; outcome: string | null; label: string | null; count: number }[]; message: string };

const HOME_UID = 1;
const AWAY_UID = 2;
// Player uids are synthetic: team * 1000 + shirt number. 0 means no player.
const playerUid = (teamUid: number, n: number) => teamUid * 1000 + n;

/** Offset to add to each period's clock so times keep climbing across periods. */
function periodOffsets(events: CoderEvent[]): Map<number, number> {
  const range = new Map<number, { min: number; max: number }>();
  for (const e of events) {
    const r = range.get(e.half);
    if (!r) range.set(e.half, { min: e.clock, max: e.clock });
    else {
      if (e.clock < r.min) r.min = e.clock;
      if (e.clock > r.max) r.max = e.clock;
    }
  }
  const out = new Map<number, number>();
  let prevEnd: number | null = null;
  for (const half of [...range.keys()].sort((a, b) => a - b)) {
    const r = range.get(half)!;
    const offset: number = prevEnd !== null && r.min < prevEnd ? Math.round(prevEnd) : 0;
    out.set(half, offset);
    prevEnd = r.max + offset;
  }
  return out;
}

export function coderToExportJson(input: CoderConvertInput): CoderConvertResult {
  const { fixture, events } = input;
  let skippedUnknownTeam = 0;
  const used: CoderEvent[] = [];
  for (const e of events) {
    if (IGNORED_EVENT_IDS.has(e.eventId)) continue;
    if (e.team !== "home" && e.team !== "away") {
      skippedUnknownTeam += 1;
      continue;
    }
    used.push(e);
  }

  const unknown = new Map<string, { eventId: string; outcome: string | null; label: string | null; count: number }>();
  for (const e of used) {
    const outcome = e.outcome ?? null;
    if (lookupStat(e.eventId, outcome, e.label)) continue;
    const k = `${statKey(e.eventId, outcome)}|${e.label ?? ""}`;
    const cur = unknown.get(k);
    if (cur) cur.count += 1;
    else unknown.set(k, { eventId: e.eventId, outcome, label: e.label ?? null, count: 1 });
  }
  if (unknown.size > 0) {
    const missing = [...unknown.values()];
    const list = missing
      .map((m) => `${m.label ?? m.eventId}${m.outcome ? ` / ${m.outcome}` : ""} (x${m.count})`)
      .join(", ");
    return {
      ok: false,
      missing,
      message: `Unknown Coder stat combination(s): ${list}. Add them to the mapping in lib/accuracy/coding-tool/stat-map.ts.`,
    };
  }

  const offsets = periodOffsets(used);
  const periodCount = new Map<number, number>();
  const allStatistics: Record<string, unknown>[] = [];
  const byCode: Record<string, number> = {};
  const players = new Map<number, { playerName: string; playerNumber: number; teamUid: number; uid: number }>();
  let uid = 0;
  for (const e of used) {
    const rows = lookupStat(e.eventId, e.outcome ?? null, e.label)!;
    const home = e.team === "home";
    const teamUid = home ? HOME_UID : AWAY_UID;
    const hasNumber = typeof e.playerNumber === "number";
    const pUid = hasNumber ? playerUid(teamUid, e.playerNumber as number) : 0;
    if (hasNumber && e.playerName && !players.has(pUid)) {
      players.set(pUid, { playerName: e.playerName, playerNumber: e.playerNumber as number, teamUid, uid: pUid });
    }
    const t = Math.max(0, Math.round(e.clock + (offsets.get(e.half) ?? 0)) - WINDOW_LEAD_SECONDS);
    periodCount.set(e.half, (periodCount.get(e.half) ?? 0) + 1);
    for (const row of rows) {
      uid += 1;
      byCode[row.code] = (byCode[row.code] ?? 0) + 1;
      allStatistics.push({
        uid,
        quarter: e.half,
        relativeTime: t,
        statTypeCode: row.code,
        statTypeName: row.name,
        ...(e.playerName ? { playerName: e.playerName } : {}),
        ...(hasNumber ? { playerNumber: e.playerNumber } : {}),
        playerUid: pUid,
        teamName: home ? fixture.homeTeam : fixture.awayTeam,
        teamUid,
        startX: e.x,
        startY: e.y,
        startWidth: 100,
        startHeight: 100,
      });
    }
  }

  const report = {
    homeTeamName: fixture.homeTeam,
    awayTeamName: fixture.awayTeam,
    uid: input.sessionId,
    homeTeamUid: HOME_UID,
    awayTeamUid: AWAY_UID,
    allParticipants: [...players.values()].map((p) => ({
      playerName: p.playerName,
      playerNumber: p.playerNumber,
      startingPosition: "",
      uid: p.uid,
      playerUid: p.uid,
      teamUid: p.teamUid,
    })),
    allStatistics,
  };
  return {
    ok: true,
    json: JSON.stringify(report),
    info: {
      events: allStatistics.length,
      byCode,
      skippedUnknownTeam,
      periods: [...offsets.entries()].map(([period, offset]) => ({
        period,
        events: periodCount.get(period) ?? 0,
        offset,
      })),
    },
  };
}
