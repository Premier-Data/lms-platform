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
};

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
  return {
    ok: true,
    fields: {
      kind: input.kind,
      sport_id: input.sport_id,
      title,
      round_id: scope.round_id,
      category_id: scope.category_id,
      video_url: video,
    },
  };
}

/** Stat codes compared for an item: the template's codes for specific stat checks, else all (empty). */
export function statScopeFor(kind: StepKind, categoryStats: readonly string[] | null | undefined): string[] {
  return kind === "specific_stats" ? [...(categoryStats ?? [])] : [];
}
