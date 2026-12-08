// Pure rules for accuracy library items. No I/O.
import {
  cleanName,
  cleanVideoUrl,
  isStepKind,
  isUuid,
  resolveStepScope,
  type StepKind,
} from "./structure";

export type ItemFields = {
  kind: StepKind;
  sport_id: string;
  title: string;
  round_id: string | null;
  category_id: string | null;
  video_url: string | null;
  /** Coding tool fixture id (pd-<n>-<n>). Only present when the input carried the key. */
  match_slug?: string | null;
  /** Premier Data Coder fixture ID (API uid). Only present when the input carried the key. */
  fixture_uid?: number | null;
};

const MATCH_SLUG_RE = /^pd-\d+-\d+$/;

export type ItemStatus = "no_master" | "ready";

export const ITEM_STATUS_LABEL: Record<ItemStatus, string> = {
  no_master: "No master JSON yet",
  ready: "Ready",
};

export function itemStatus(hasMaster: boolean): ItemStatus {
  return hasMaster ? "ready" : "no_master";
}

/**
 * Validate and normalise an item body. `category` is the chosen category
 * template (looked up by the caller); its sport must match the item's sport
 * for specific stat checks.
 */
export function cleanItemInput(
  input: Record<string, unknown>,
  category: { sport_id: string } | null | undefined
): { ok: true; fields: ItemFields } | { ok: false; error: string } {
  if (!isStepKind(input.kind)) return { ok: false, error: "Invalid kind" };
  const title = cleanName(input.title);
  if (!title) return { ok: false, error: "A title is required" };
  const video = cleanVideoUrl(input.video_url);
  if (video === undefined) return { ok: false, error: "Video URL must be an http(s) link" };
  if (!isUuid(input.sport_id)) return { ok: false, error: "A sport is required" };
  const roundId = typeof input.round_id === "string" && input.round_id ? input.round_id : null;
  const categoryId =
    typeof input.category_id === "string" && input.category_id ? input.category_id : null;
  const scope = resolveStepScope(input.kind, roundId, categoryId, category?.sport_id, input.sport_id);
  if (!scope.ok) return { ok: false, error: scope.error.replace("step", "item") };
  const fields: ItemFields = {
    kind: input.kind,
    sport_id: input.sport_id,
    title,
    round_id: scope.round_id,
    category_id: scope.category_id,
    video_url: video,
  };
  // Left out when the key is absent so an update does not wipe the stored slug.
  if ("match_slug" in input) {
    const raw = typeof input.match_slug === "string" ? input.match_slug.trim() : "";
    if (input.match_slug != null && typeof input.match_slug !== "string") {
      return { ok: false, error: "Match slug must look like pd-815-32797" };
    }
    if (raw && !MATCH_SLUG_RE.test(raw)) {
      return { ok: false, error: "Match slug must look like pd-815-32797" };
    }
    fields.match_slug = raw || null;
  }
  if ("fixture_uid" in input) {
    const v = input.fixture_uid;
    const blank = v == null || (typeof v === "string" && v.trim() === "");
    if (blank) fields.fixture_uid = null;
    else {
      const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : NaN;
      if (!Number.isInteger(n) || n <= 0 || n > 2_147_483_647) {
        return { ok: false, error: "Fixture ID must be a positive whole number" };
      }
      fields.fixture_uid = n;
    }
  }
  return { ok: true, fields };
}

/** Stat codes compared for an item: the template's codes for specific stat checks, else all (empty). */
export function statScopeFor(kind: StepKind, categoryStats: readonly string[] | null | undefined): string[] {
  return kind === "specific_stats" ? [...(categoryStats ?? [])] : [];
}
