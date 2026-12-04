// Filtering and group selection for the template stat picker. Pure.
export type PickerStat = { code: string; name: string; group: string };

/** Stats whose name or code contains the query (case-insensitive). Catalog order is kept. */
export function filterStats(stats: readonly PickerStat[], query: string): PickerStat[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...stats];
  return stats.filter((s) => s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q));
}

/** Groups in first-seen order with their stats. */
export function groupStats(stats: readonly PickerStat[]): { group: string; stats: PickerStat[] }[] {
  const out: { group: string; stats: PickerStat[] }[] = [];
  for (const s of stats) {
    let g = out.find((x) => x.group === s.group);
    if (!g) {
      g = { group: s.group, stats: [] };
      out.push(g);
    }
    g.stats.push(s);
  }
  return out;
}

/**
 * Select or clear every visible row of one group. Rows hidden by the search,
 * and other groups, are not touched. The result is in catalog order.
 */
export function toggleGroup(
  catalog: readonly PickerStat[],
  value: readonly string[],
  visible: readonly PickerStat[],
  group: string,
  select: boolean
): string[] {
  const rows = new Set(visible.filter((s) => s.group === group).map((s) => s.code.toLowerCase()));
  const chosen = new Set(value.map((c) => c.toLowerCase()));
  for (const code of rows) {
    if (select) chosen.add(code);
    else chosen.delete(code);
  }
  return catalog.filter((s) => chosen.has(s.code.toLowerCase())).map((s) => s.code);
}

/** Select or clear every visible row. Catalog order. */
export function toggleVisible(
  catalog: readonly PickerStat[],
  value: readonly string[],
  visible: readonly PickerStat[],
  select: boolean
): string[] {
  const chosen = new Set(value.map((c) => c.toLowerCase()));
  for (const s of visible) {
    if (select) chosen.add(s.code.toLowerCase());
    else chosen.delete(s.code.toLowerCase());
  }
  return catalog.filter((s) => chosen.has(s.code.toLowerCase())).map((s) => s.code);
}

/** Toggle one code, keeping catalog order. */
export function toggleOne(catalog: readonly PickerStat[], value: readonly string[], code: string): string[] {
  const c = code.toLowerCase();
  const chosen = new Set(value.map((v) => v.toLowerCase()));
  if (chosen.has(c)) chosen.delete(c);
  else chosen.add(c);
  return catalog.filter((s) => chosen.has(s.code.toLowerCase())).map((s) => s.code);
}
