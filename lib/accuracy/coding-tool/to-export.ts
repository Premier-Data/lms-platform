// Converts a coding-tool session to the export JSON the grading engine reads
// (allStatistics + allParticipants, see compare/json-adapter.ts).
import { IGNORED_EVENT_IDS, STAT_MAP, statKey } from "./stat-map";
import type { ApiPlayer, ApiSession } from "./types";

export type ConvertResult =
  | { ok: true; json: string; stats: { events: number; byCode: Record<string, number> } }
  | { ok: false; missing: { eventId: string; outcome: string | null; count: number }[]; message: string };

const HOME_UID = 1;
const AWAY_UID = 2;
// Player uids are synthetic: team * 1000 + shirt number. 0 means no player.
const playerUid = (teamUid: number, n: number) => teamUid * 1000 + n;

function halfStart(session: ApiSession, half: number): number {
  let min: number | null = null;
  for (const e of session.events) {
    if (e.half === half && (min === null || e.clock < min)) min = e.clock;
  }
  return min === null ? 0 : Math.round(min);
}

function participants(players: ApiPlayer[] | undefined, teamUid: number) {
  return (players ?? []).map((p) => {
    const uid = playerUid(teamUid, p.number);
    return {
      playerName: p.name,
      playerNumber: p.number,
      startingPosition: p.position ?? "",
      uid,
      playerUid: uid,
      teamUid,
    };
  });
}

export function sessionToExportJson(session: ApiSession): ConvertResult {
  const unknown = new Map<string, { eventId: string; outcome: string | null; count: number }>();
  for (const e of session.events) {
    if (IGNORED_EVENT_IDS.has(e.eventId)) continue;
    const outcome = e.outcome ?? null;
    const k = statKey(e.eventId, outcome);
    if (STAT_MAP[k]) continue;
    const cur = unknown.get(k);
    if (cur) cur.count += 1;
    else unknown.set(k, { eventId: e.eventId, outcome, count: 1 });
  }
  if (unknown.size > 0) {
    const missing = [...unknown.values()];
    const label = new Map(session.events.map((e) => [e.eventId, e.eventLabel]));
    const list = missing
      .map((m) => `${label.get(m.eventId) ?? m.eventId}${m.outcome ? ` / ${m.outcome}` : ""} (x${m.count})`)
      .join(", ");
    return {
      ok: false,
      missing,
      message: `Unknown coding-tool stat combination(s): ${list}. Add them to the mapping in lib/accuracy/coding-tool/stat-map.ts.`,
    };
  }

  const allStatistics: Record<string, unknown>[] = [];
  const byCode: Record<string, number> = {};
  let uid = 0;
  for (const e of session.events) {
    if (IGNORED_EVENT_IDS.has(e.eventId)) continue;
    const rows = STAT_MAP[statKey(e.eventId, e.outcome ?? null)];
    const home = e.team === "home";
    const teamUid = home ? HOME_UID : AWAY_UID;
    const hasNumber = typeof e.playerNumber === "number";
    for (const row of rows) {
      uid += 1;
      byCode[row.code] = (byCode[row.code] ?? 0) + 1;
      allStatistics.push({
        uid,
        quarter: e.half,
        relativeTime: Math.round(e.clock),
        statTypeCode: row.code,
        statTypeName: row.name,
        ...(e.playerName ? { playerName: e.playerName } : {}),
        ...(hasNumber ? { playerNumber: e.playerNumber } : {}),
        playerUid: hasNumber ? playerUid(teamUid, e.playerNumber as number) : 0,
        teamName: home ? session.homeTeam : session.awayTeam,
        teamUid,
        startX: e.x,
        startY: e.y,
        startWidth: 100,
        startHeight: 100,
      });
    }
  }

  const report = {
    homeTeamName: session.homeTeam,
    awayTeamName: session.awayTeam,
    uid: session.session.id,
    homeTeamUid: HOME_UID,
    awayTeamUid: AWAY_UID,
    q1Start: halfStart(session, 1),
    q2Start: halfStart(session, 2),
    q3Start: 0,
    q4Start: 0,
    allParticipants: [
      ...participants(session.homePlayers, HOME_UID),
      ...participants(session.awayPlayers, AWAY_UID),
    ],
    allStatistics,
  };
  return { ok: true, json: JSON.stringify(report), stats: { events: allStatistics.length, byCode } };
}
