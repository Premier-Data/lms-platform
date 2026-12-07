// Maps LMS values to the values the copied dashboard pages expect.
// The pages test `sport === "afl" || sport === "football"` and group checks by a
// dashboard CheckCategory. The accuracy_sports key stays separate and is only used for grading.

export type PayloadSport = "afl" | "football" | null;
export type PayloadCategory = "specific_stats" | "golden_accuracy" | null;

export function payloadSport(sportKey: string | null | undefined): PayloadSport {
  if (sportKey === "aussie_rules") return "afl";
  if (sportKey === "soccer") return "football";
  return null;
}

/** accuracy_items.kind to a dashboard check category. Practice has no dashboard value. */
export function payloadCategory(kind: string | null | undefined): PayloadCategory {
  if (kind === "specific_stats") return "specific_stats";
  if (kind === "golden_accuracy") return "golden_accuracy";
  return null;
}
