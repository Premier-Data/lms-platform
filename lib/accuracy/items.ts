// Pure rules for accuracy library items. No I/O.
import {
  cleanName,
  cleanVideoUrl,
  isStepKind,
  resolveStepScope,
  type StepKind,
} from "./structure";

export type ItemFields = {
  kind: StepKind;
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
 * Validate and normalise an item body. categoryRoundId is the round the chosen
 * category belongs to (looked up by the caller), used for specific stat checks.
 */
export function cleanItemInput(
  input: Record<string, unknown>,
  categoryRoundId: string | null | undefined
): { ok: true; fields: ItemFields } | { ok: false; error: string } {
  if (!isStepKind(input.kind)) return { ok: false, error: "Invalid kind" };
  const title = cleanName(input.title);
  if (!title) return { ok: false, error: "A title is required" };
  const video = cleanVideoUrl(input.video_url);
  if (video === undefined) return { ok: false, error: "Video URL must be an http(s) link" };
  const roundId = typeof input.round_id === "string" && input.round_id ? input.round_id : null;
  const categoryId =
    typeof input.category_id === "string" && input.category_id ? input.category_id : null;
  const scope = resolveStepScope(input.kind, roundId, categoryId, categoryRoundId);
  if (!scope.ok) return { ok: false, error: scope.error.replace("step", "item") };
  return {
    ok: true,
    fields: {
      kind: input.kind,
      title,
      round_id: scope.round_id,
      category_id: scope.category_id,
      video_url: video,
    },
  };
}

/** Stats compared for an item: the category's stats for specific stat checks, else all (empty). */
export function statScopeFor(kind: StepKind, categoryStats: readonly string[] | null | undefined): string[] {
  return kind === "specific_stats" ? [...(categoryStats ?? [])] : [];
}
