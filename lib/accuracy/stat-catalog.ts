// Seed stat lists per sport, and the markers that are never stats. Pure.
//
// Aussie Rules: codes and names come from a TeamTrack session export
// (pd-609-35428). Where one code carries several statTypeName values the most
// common one is kept. Soccer: one entry per code of the dashboard's
// STAT_CODE_MAP (json-adapter.ts), named and grouped with the adapter's own
// defaultMapStatName / defaultMapCategory, so the names match the dashboard.
// Codes found later in an uploaded master are added through stats-from-json.
import { defaultMapCategory, defaultMapStatName } from "./compare/json-adapter";
import { AUSSIE_RULES_KEY, SOCCER_KEY } from "./sports";

export type CatalogStat = { code: string; name: string; group: string };

const a = (group: string, rows: [string, string][]): CatalogStat[] =>
  rows.map(([code, name]) => ({ code, name, group }));

export const AFL_STATS: readonly CatalogStat[] = [
  ...a("Disposals", [
    ["kick", "Effective Kick"],
    ["kickeffective", "Effective Kick"],
    ["kickineffective", "Ineffective Kick"],
    ["handball", "Effective Handball"],
    ["handballeffective", "Effective Handball"],
    ["handballineffective", "Ineffective Handball"],
    ["handballreceive", "Handball Receive"],
    ["kickin", "Kick In"],
  ]),
  ...a("Marks", [
    ["markuncontested", "Uncontested Mark"],
    ["contestedmark", "Contested Mark"],
    ["interceptmark", "Intercept Mark"],
    ["markinside50deep", "Mark i50 - Deep"],
    ["markinside50shallow", "Mark i50 - Shallow"],
  ]),
  ...a("Scoring", [
    ["Goal", "Shot"],
    ["behind", "Behind"],
    ["rushedbehind", "Rushed Behind"],
    ["setshot", "Set Shot"],
    ["shotinplay", "Shot in Play"],
    ["inside50", "Shallow I50"],
    ["shallowinside50", "Shallow I50"],
    ["deepinside50", "Deep I50"],
    ["rebound50", "Rebound 50 - Shallow"],
    ["rebound50shallow", "Rebound 50 - Shallow"],
    ["rebound50deep", "Rebound 50 - Deep"],
  ]),
  ...a("Ruck and clearance", [
    ["Clearance", "Clearance"],
    ["hitout", "Hit Out"],
    ["hitoutadvantage", "Hit Out to Advantage"],
    ["gatherhitout", "Contested Gather"],
    ["gatherruck", "Ruck Gather"],
    ["gather", "Gather"],
  ]),
  ...a("Possession", [
    ["hardballget", "Hard Ball Get"],
    ["looseballget", "Loose Ball Get"],
    ["possessionintercept", "Intercept Possession"],
    ["turnover", "Turnover"],
    ["bounce", "Bounce"],
  ]),
  ...a("Defence", [
    ["TackleEffective", "Tackle Eff"],
    ["TackleIneffective", "Tackle Ineff"],
    ["pressureact", "Pressure Act"],
    ["chase", "Chase"],
    ["spoil", "Spoil"],
    ["smother", "Smother"],
    ["Block", "Block"],
    ["knockon", "Knock On"],
  ]),
  ...a("Free kicks", [
    ["free_trip", "Trip"],
    ["free_highcontact", "High contact"],
    ["free_holdingtheball", "Holding the ball"],
    ["free_holdingtheman", "Holding the man"],
    ["free_incorrectdisposal", "Incorrect Disposal"],
    ["free_pushinback", "Push in the back"],
    ["free_kickingindanger", "Kicking in danger"],
    ["free_ruckinfringement", "Ruck Infringement"],
    ["free_choppingthearm", "Chopping the arm"],
    ["free_otherfree", "Other Free Kick"],
  ]),
  ...a("Other", [
    ["outonthefull", "Out on the full"],
    ["outofbounds", "Out of Bounds"],
    ["50mpenalty", "50m Penalty"],
  ]),
];

/** Non-stat markers in an Aussie Rules export. Never selectable, never graded. */
export const AFL_MARKER_CODES: readonly string[] = [
  "StartHalf",
  "EndHalf",
  "startquarter",
  "endquarter",
  "pauseaudit",
  "startaudit",
  "validate",
  "completeaway",
  "centrebounce",
  "aroundgroundbounce",
  "boundarythrow",
  "forwardhalf",
  "backhalf",
  "inside50home",
  "inside50away",
];

// Soccer codes with the feed's real casing: one per STAT_CODE_MAP key.
const SOCCER_CODES: readonly string[] = [
  "ShortPassEffective",
  "ShortPassIneffective",
  "LongPassEffective",
  "LongPassIneffective",
  "ThroughBallEffective",
  "ThroughBallIneffective",
  "CrossEffective",
  "CrossIneffective",
  "Cross",
  "ThroughBall",
  "FreeKickPass",
  "Carry",
  "Touch",
  "Header",
  "Corner",
  "ThrowIn",
  "KickOff",
  "DribbleEffective",
  "DribbleIneffective",
  "TackleEffective",
  "TackleIneffective",
  "BallRecovery",
  "Clearance",
  "Interception",
  "Intercept",
  "AerialWin",
  "AerialLoss",
  "GroundDuelWin",
  "GroundDuelLoss",
  "Foul",
  "FoulDrawn",
  "Offside",
  "Save",
  "Block",
  "Punch",
  "Claimed",
  "Rebound",
  "KeeperThrowSuccessful",
  "KeeperThrowUnsuccessful",
  "GoalKickSuccessful",
  "GoalKickUnsuccessful",
  "ShotOffTarget",
  "ShotSaved",
  "ShotBlocked",
  "FreeKickShot",
  "Goal",
];

// Duel stats are listed under "Other" in the stat picker. Grading still uses the
// adapter category (General Play), which is the dashboard's and is drift-checked.
const SOCCER_OTHER_CODES: readonly string[] = ["AerialWin", "AerialLoss", "GroundDuelWin", "GroundDuelLoss"];
export const SOCCER_STATS: readonly CatalogStat[] = SOCCER_CODES.map((code) => {
  const name = defaultMapStatName("", code);
  const group = SOCCER_OTHER_CODES.includes(code) ? "Other" : defaultMapCategory(code, name);
  return { code, name, group };
});

export const SOCCER_MARKER_CODES: readonly string[] = [
  "Substitute",
  "StartHalf",
  "EndHalf",
  "BackThird",
  "MiddleThird",
  "FrontThird",
  "PenaltyBox",
];

export function catalogFor(sportKey: string | null | undefined): readonly CatalogStat[] {
  if (sportKey === AUSSIE_RULES_KEY) return AFL_STATS;
  if (sportKey === SOCCER_KEY) return SOCCER_STATS;
  return [];
}

export function markersFor(sportKey: string | null | undefined): readonly string[] {
  if (sportKey === AUSSIE_RULES_KEY) return AFL_MARKER_CODES;
  if (sportKey === SOCCER_KEY) return SOCCER_MARKER_CODES;
  return [];
}

const lc = (s: string) => s.trim().toLowerCase();

export function isMarkerCode(sportKey: string | null | undefined, code: string | null | undefined): boolean {
  if (!code) return false;
  const c = lc(code);
  return markersFor(sportKey).some((m) => lc(m) === c);
}

/** The catalog's own casing of a code, or null when the sport's catalog lacks it. */
export function canonicalCode(sportKey: string | null | undefined, code: string): string | null {
  const c = lc(code);
  return catalogFor(sportKey).find((s) => lc(s.code) === c)?.code ?? null;
}

export function groupFor(sportKey: string | null | undefined, code: string | null | undefined): string {
  if (!code) return "Other";
  const c = lc(code);
  return catalogFor(sportKey).find((s) => lc(s.code) === c)?.group ?? "Other";
}

// The copied comparer collapses depth variants ("Shallow I50" vs "Deep I50")
// only for the dashboard's own labels, which use plurals for marks and
// rebounds. These labels make the TeamTrack names collapse the same way.
export const AFL_GRADE_LABEL_OVERRIDES: Readonly<Record<string, string>> = {
  markinside50shallow: "Marks i50 - Shallow",
  markinside50deep: "Marks i50 - Deep",
  rebound50: "Rebound 50s - Shallow",
  rebound50shallow: "Rebound 50s - Shallow",
  rebound50deep: "Rebound 50s - Deep",
};

/** Label an Aussie Rules event grades under: override, else catalog name, else the feed's name. */
export function aflGradeLabel(code: string | undefined, name: string): string {
  if (code) {
    const c = lc(code);
    const override = AFL_GRADE_LABEL_OVERRIDES[c];
    if (override) return override;
    const hit = AFL_STATS.find((s) => lc(s.code) === c);
    if (hit) return hit.name;
  }
  return name;
}
