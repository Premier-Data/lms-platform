// Coding-tool (eventId, outcome) -> export rows. Built from the pd-815-32797
// session and its exported JSON (same events, compared row by row).
// A combination missing here makes the fetch fail and name it, so it can be added.

export type ExportRow = { code: string; name: string };

/** eventIds that carry no stat and are never exported. */
export const IGNORED_EVENT_IDS: ReadonlySet<string> = new Set(["substitute", "start-half", "end-half"]);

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
  "shot|Blocked": r("ShotBlocked", "Shot"),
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
};
