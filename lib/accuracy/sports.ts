// Sports for the accuracy model. Pure, no I/O.
// `key` selects the grading profile: "aussie_rules" gets the AFL profile
// (its own markers and labels). Any other key uses the soccer-style adapter
// defaults plus the catalog marker list for that sport.
export type SportKey = string;

export type SeedSport = { key: SportKey; name: string; position: number };

export const AUSSIE_RULES_KEY = "aussie_rules";
export const SOCCER_KEY = "soccer";

export const SEED_SPORTS: readonly SeedSport[] = [
  { key: AUSSIE_RULES_KEY, name: "Aussie Rules", position: 0 },
  { key: SOCCER_KEY, name: "Soccer", position: 1 },
];

export function isAflSport(key: string | null | undefined): boolean {
  return key === AUSSIE_RULES_KEY;
}

/** Lower-case slug for a new sport's key, or null when nothing usable is left. */
export function sportKeyFromName(name: string): string | null {
  const key = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return key ? key : null;
}
