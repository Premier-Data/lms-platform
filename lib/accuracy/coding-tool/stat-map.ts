// Coding-tool (eventId, outcome) -> export rows. Built from the pd-815-32797
// session and its exported JSON (same events, compared row by row).
// A combination missing here makes the fetch fail and name it, so it can be added.

export type ExportRow = { code: string; name: string };
import { isIgnoredEventCode } from "../ignored-events";

/** eventIds that carry no stat and are never exported. */
export const IGNORED_EVENT_IDS: ReadonlySet<string> = new Set(["substitute", "start-half", "end-half"]);
/** True for eventIds the fetch skips: the no-stat ones above plus Own Goal / Drop Ball (shared with the master merge). */
export const isIgnoredEventId = (eventId: string): boolean => IGNORED_EVENT_IDS.has(eventId) || isIgnoredEventCode(eventId);

export const statKey = (eventId: string, outcome: string | null | undefined) => `${eventId}|${outcome ?? ""}`;

const r = (code: string, name: string): ExportRow[] => [{ code, name }];
const HEADER: ExportRow = { code: "Header", name: "Header" };

/** Each combination maps to one or more export rows (a header shot is a Header plus a shot). */
export const STAT_MAP: Readonly<Record<string, ExportRow[]>> = {
  "header-pass|": r("Header", "Header"),
  "pass|": r("Pass", "Pass"),
  "aerial-duel|Lost": r("AerialLoss", "Aerial Duel"),
  "aerial-duel|Won": r("AerialWin", "Aerial Duel"),
  "foul|Against": r("Foul", "Foul"),
  "foul|Drawn": r("FoulDrawn", "Foul"),
  "clearance|": r("Clearance", "Clearance"),
  "ground-duel|Lost": r("GroundDuelLoss", "Ground Duel"),
  "ground-duel|Won": r("GroundDuelWin", "Ground Duel"),
  "tackle|Successful": r("TackleEffective", "Tackle"),
  "tackle|Unsuccessful": r("TackleIneffective", "Tackle"),
  "ball-recovery|": r("BallRecovery", "Ball Recovery"),
  "keeper|Save": r("Save", "Keeper"),
  "keeper|Throw Successful": r("KeeperThrowSuccessful", "Keeper"),
  "keeper|Claim": r("Claimed", "Keeper"),
  "keeper|Catch": r("Catch", "Keeper"),
  "keeper|Goal Kick Unsuccessful": r("GoalKickUnsuccessful", "Keeper"),
  "carry|": r("Carry", "Carry"),
  "touch|": r("Touch", "Touch"),
  "cross|": r("Cross", "Cross"),
  "block|": r("Block", "Block"),
  "through-ball|": r("ThroughBall", "Through Ball"),
  "throw-in|": r("ThrowIn", "Throw In"),
  "intercept|": r("Intercept", "Intercept"),
  "dribble|Successful": r("DribbleEffective", "Dribble"),
  "dribble|Unsuccessful": r("DribbleIneffective", "Dribble"),
  "shot|Save/Rebound": r("ShotSaved", "Shot"),
  "shot|Saved": r("ShotSaved", "Shot"),
  "shot|Off Target": r("ShotOffTarget", "Shot"),
  "shot|Blocked": r("ShotOffTarget", "Shot"),
  "shot|Goal": r("Goal", "Shot"),
  "header-shot|Saved": [HEADER, { code: "ShotSaved", name: "Header Shot" }],
  "header-shot|Off Target": [HEADER, { code: "ShotOffTarget", name: "Header Shot" }],
  "free-kick|Pass": r("FreeKickPass", "Free Kick"),
  "free-kick|Cross": r("FreeKickCross", "Free Kick"),
  "corner|Pass": r("Corner", "Corner"),
  "corner|Cross": r("Corner", "Corner"),
  "card|Yellow": r("YellowCard", "Card"),
  "penalty|Shot Saved": r("ShotSaved", "Penalty"),
  "kick-off|Pass": r("KickOff", "Kick Off"),
  // Premier Data Coder combinations (fixture 34334, pd-827-34334).
  "pass|Short Successful": r("ShortPassEffective", "Pass"),
  "pass|Short Unsuccessful": r("ShortPassIneffective", "Pass"),
  "pass|Long Successful": r("ShortPassEffective", "Long Pass Successful"),
  "pass|Long Unsuccessful": r("ShortPassIneffective", "Long Pass Unsuccessful"),
  "keeper|Goal Kick Successful": r("GoalKickSuccessful", "Keeper"),
  "free-kick|Shot": r("FreeKickShot", "Free Kick"),
  "header-shot|Goal": [HEADER, { code: "Goal", name: "Header Shot" }],
  "header-shot|Save/Rebound": [HEADER, { code: "ShotSaved", name: "Header Shot" }],
  "offside|": r("Offside", "Offside"),
  // Coder events whose eventId alone names the stat (no outcome). Codes match the old Teamtrack masters.
  "kick-off|": r("KickOff", "Kick Off"),
  "corner|": r("Corner", "Corner"),
  "rebound|": r("rebound", "Rebound"),
  "catch|": r("catch", "Catch"),
  "punch|": r("punch", "Punch"),
  "goalkickunsuccessful|": r("goalkickunsuccessful", "Goal Kick Unsuccessful"),
  "freekickshot|": r("freekickshot", "Free Kick Shot"),
  "penalty|": r("Penalty", "Penalty"),
};
/**
 * Coder API combinations where (eventId, outcome) alone is ambiguous, so the label decides.
 * Key: eventId|outcome|label. Evidence (fixture 32797 raw payload): pass|Successful is both
 * "Short Pass Successful" and "Long Pass Successful"; shot|Off Target is both "Shot Off Target"
 * and "Shot Blocked"; every keeper event has a null outcome and differs by label only.
 */
export const LABEL_STAT_MAP: Readonly<Record<string, ExportRow[]>> = {
  "pass|Successful|Short Pass Successful": r("ShortPassEffective", "Pass"),
  "pass|Unsuccessful|Short Pass Unsuccessful": r("ShortPassIneffective", "Pass"),
  "pass|Successful|Long Pass Successful": r("ShortPassEffective", "Long Pass Successful"),
  "pass|Unsuccessful|Long Pass Unsuccessful": r("ShortPassIneffective", "Long Pass Unsuccessful"),
  "through-ball|Successful|Through Ball Successful": r("ThroughBallEffective", "Through Ball"),
  "through-ball|Unsuccessful|Through Ball Unsuccessful": r("ThroughBallIneffective", "Through Ball"),
  "cross|Successful|Cross Successful": r("CrossEffective", "Cross"),
  // The Coder label is spelled "Unsuccesful" (one s), as in the dashboard XML.
  "cross|Unsuccessful|Cross Unsuccesful": r("CrossIneffective", "Cross"),
  "shot|On Target|Shot Saved": r("ShotSaved", "Shot"),
  "shot|Off Target|Shot Off Target": r("ShotOffTarget", "Shot"),
  "shot|Off Target|Shot Blocked": r("ShotOffTarget", "Shot"),
  // Keepers have no outcome; the label decides the stat. Distinct codes (as fixture 34334 and the analyst files),
  // so the comparison names them Claims / Keeper Throws Successful / Goal Kicks Successful instead of Saves.
  "keeper||Save": r("Save", "Save"),
  "keeper||Claimed": r("Claimed", "Claimed"),
  "keeper||Keeper Throw Successful": r("KeeperThrowSuccessful", "Keeper Throw Successful"),
  "keeper||Goal Kick Successful": r("GoalKickSuccessful", "Goal Kick Successful"),
};
/** Rows for a Coder event: the label-specific entry first, then the (eventId, outcome) entry. */
export function lookupStat(eventId: string, outcome: string | null | undefined, label?: string | null): ExportRow[] | undefined {
  return LABEL_STAT_MAP[`${statKey(eventId, outcome)}|${label ?? ""}`] ?? STAT_MAP[statKey(eventId, outcome)];
}
