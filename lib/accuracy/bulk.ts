// Bulk creation plan: one item per category template of a sport for a round.
// Pure, no I/O.
import type { StepKind } from "./structure";

export type BulkTemplate = { id: string; name: string };
export type BulkExisting = { title: string; round_id: string | null; category_id: string | null };
export type BulkPlanItem = { title: string; category_id: string | null; round_id: string | null };

const KIND_TITLE: Record<Exclude<StepKind, "specific_stats">, string> = {
  golden_accuracy: "Golden game",
  practice: "Practice game",
};

/**
 * Items to create and items to skip. Specific stat checks make one item per
 * template ("Round 1 - Scoring") and match existing items on round and
 * category. Golden and practice items store no round or category, so they are
 * matched on their title ("Round 1 - Golden game"). `existing` holds the
 * items of the same sport and kind.
 */
export function planBulk(input: {
  kind: StepKind;
  roundName: string;
  roundId: string | null;
  templates: readonly BulkTemplate[];
  existing: readonly BulkExisting[];
}): { create: BulkPlanItem[]; skipped: string[] } {
  const { kind, roundName, roundId, templates, existing } = input;
  const create: BulkPlanItem[] = [];
  const skipped: string[] = [];
  if (kind === "specific_stats") {
    const have = new Set(
      existing.filter((e) => e.round_id === roundId).map((e) => e.category_id)
    );
    for (const t of templates) {
      const title = `${roundName} - ${t.name}`;
      if (roundId && have.has(t.id)) skipped.push(title);
      else create.push({ title, category_id: t.id, round_id: roundId });
    }
    return { create, skipped };
  }
  const title = `${roundName} - ${KIND_TITLE[kind]}`;
  const exists = existing.some((e) => e.title.trim().toLowerCase() === title.toLowerCase());
  if (exists) skipped.push(title);
  else create.push({ title, category_id: null, round_id: null });
  return { create, skipped };
}
