// Validation helpers for the accuracy structure admin routes. Pure, no I/O.

export const STEP_KINDS = ["specific_stats", "golden_accuracy", "practice"] as const;
export type StepKind = (typeof STEP_KINDS)[number];

export const MAX_STATS_PER_CATEGORY = 200;
export const MAX_STAT_LENGTH = 100;
export const MAX_NAME_LENGTH = 120;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

export function isStepKind(v: unknown): v is StepKind {
  return typeof v === "string" && (STEP_KINDS as readonly string[]).includes(v);
}

/** Trim, drop blanks, drop case-insensitive duplicates, cap length and count. */
export function cleanStats(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== "string") continue;
    const s = raw.trim().slice(0, MAX_STAT_LENGTH);
    if (!s) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= MAX_STATS_PER_CATEGORY) break;
  }
  return out;
}

/** Trimmed non-empty name, or null. */
export function cleanName(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const s = input.trim().slice(0, MAX_NAME_LENGTH);
  return s ? s : null;
}

/** http(s) URL or null. Empty input gives null; an invalid URL gives undefined. */
export function cleanVideoUrl(input: unknown): string | null | undefined {
  if (input === null || input === undefined) return null;
  if (typeof input !== "string") return undefined;
  const s = input.trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:" ? s : undefined;
  } catch {
    return undefined;
  }
}

/** Integer >= min, or undefined when not a valid integer. */
export function cleanInt(input: unknown, min: number): number | undefined {
  const n =
    typeof input === "number"
      ? input
      : typeof input === "string" && input.trim() !== ""
        ? Number(input)
        : NaN;
  return Number.isInteger(n) && n >= min ? n : undefined;
}

/**
 * Round and template rules for an item. A specific stats item needs a round and
 * a category template, and the template must belong to the item's sport.
 * Golden and practice items belong to no round or template (they grade all
 * stats of their sport), so both are cleared.
 */
export function resolveStepScope(
  kind: StepKind,
  roundId: string | null,
  categoryId: string | null,
  categorySportId: string | null | undefined,
  sportId: string | null
): { ok: true; round_id: string | null; category_id: string | null } | { ok: false; error: string } {
  if (kind !== "specific_stats") {
    return { ok: true, round_id: null, category_id: null };
  }
  if (!roundId || !categoryId) {
    return { ok: false, error: "A specific stats step needs a round and a category" };
  }
  if (!sportId || categorySportId !== sportId) {
    return { ok: false, error: "The category template does not belong to that sport" };
  }
  return { ok: true, round_id: roundId, category_id: categoryId };
}
