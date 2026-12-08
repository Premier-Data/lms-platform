// Averages and groupings for the history page. Pure.
// Same arithmetic as the dashboard's averageGroups: a plain mean of each check's stored value.
import type { HistoryRow } from "./load-history";

/** Mean of `accuracy` (0 to 1), or null when there are no rows. */
export function overallAverage(rows: HistoryRow[]): number | null {
  if (rows.length === 0) return null;
  return rows.reduce((sum, r) => sum + r.accuracy, 0) / rows.length;
}

export type Summary = { key: string; name: string; checks: number; average: number; latest: string };

function summarise(rows: HistoryRow[], keyOf: (r: HistoryRow) => string, nameOf: (r: HistoryRow) => string): Summary[] {
  const groups = new Map<string, HistoryRow[]>();
  for (const r of rows) {
    const k = keyOf(r);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups.entries()]
    .map(([key, list]) => ({
      key,
      name: nameOf(list[0]),
      checks: list.length,
      average: overallAverage(list) ?? 0,
      latest: list.reduce((m, r) => (r.created_at > m ? r.created_at : m), list[0].created_at),
    }))
    .sort((a, b) => b.average - a.average || a.name.localeCompare(b.name));
}

/** One entry per learner, best average first. */
export function analystSummaries(rows: HistoryRow[]): Summary[] {
  return summarise(rows, (r) => r.learner_id, (r) => r.learner_name || "-");
}

export const NO_LOCATION = "No location";

/** One entry per profile location. Learners without a location go to the "No location" bucket. */
export function locationSummaries(rows: HistoryRow[]): Summary[] {
  const loc = (r: HistoryRow) => r.learner_location?.trim() || NO_LOCATION;
  return summarise(rows, loc, loc);
}
