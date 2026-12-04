// Category templates: one stat set per sport and category, shared by every
// round. Pure, no I/O.
import { cleanName, cleanStats, type StepKind } from "./structure";

export type Template = {
  id: string;
  sport_id: string;
  name: string;
  stat_codes: string[];
};

export type TemplateInput = { name: string; stat_codes: string[] };

/**
 * Validate a template body. `catalogCodes` are the codes of the template's
 * sport; chosen codes are matched case-insensitively and stored in the
 * catalog's casing.
 */
export function cleanTemplateInput(
  input: { name?: unknown; stat_codes?: unknown },
  catalogCodes: readonly string[]
): { ok: true; value: TemplateInput } | { ok: false; error: string } {
  const name = cleanName(input.name);
  if (!name) return { ok: false, error: "A template name is required" };
  const byLower = new Map(catalogCodes.map((c) => [c.toLowerCase(), c]));
  const codes: string[] = [];
  for (const raw of cleanStats(input.stat_codes)) {
    const canonical = byLower.get(raw.toLowerCase());
    if (!canonical) return { ok: false, error: `Unknown stat: ${raw}` };
    codes.push(canonical);
  }
  return { ok: true, value: { name, stat_codes: codes } };
}

/** Codes only (for a PUT that changes stat_codes and leaves the name alone). */
export function cleanStatCodes(
  input: unknown,
  catalogCodes: readonly string[]
): { ok: true; codes: string[] } | { ok: false; error: string } {
  const r = cleanTemplateInput({ name: "x", stat_codes: input }, catalogCodes);
  return r.ok ? { ok: true, codes: r.value.stat_codes } : { ok: false, error: r.error };
}

/**
 * Stat codes an item is graded on. Specific stat items use their category
 * template, which must belong to the item's sport. Golden and practice items
 * use no template (all stats of the sport). An empty template means all stats.
 */
export function resolveScope(
  item: { kind: StepKind; sport_id: string | null; category_id: string | null },
  templates: readonly Template[]
): { ok: true; codes: string[]; templateId: string | null } | { ok: false; error: string } {
  if (item.kind !== "specific_stats") return { ok: true, codes: [], templateId: null };
  const template = templates.find((t) => t.id === item.category_id);
  if (!template) return { ok: false, error: "This item's category template was not found" };
  if (!item.sport_id || template.sport_id !== item.sport_id) {
    return { ok: false, error: "This item's category template belongs to a different sport" };
  }
  return { ok: true, codes: [...template.stat_codes], templateId: template.id };
}
