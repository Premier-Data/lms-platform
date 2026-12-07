// SQL form of the dispute archive rule. A dispute is archived (see ./archive isArchived)
// when it was raised more than ARCHIVE_AFTER_DAYS Sydney calendar days ago, so it is NOT
// archived exactly when created_at >= archiveCutoffIso(now).
import { ARCHIVE_AFTER_DAYS } from "./archive";
import { addDays, sydneyDay, sydneyToday } from "./dailyBreakdown";

const HOUR = 3_600_000;

/** The instant at which the Sydney calendar day ARCHIVE_AFTER_DAYS days before today starts. */
export function archiveCutoffIso(now: Date = new Date()): string {
  const ymd = addDays(sydneyToday(now), -ARCHIVE_AFTER_DAYS);
  const [y, m, d] = ymd.split("-").map(Number);
  const midnightUtc = Date.UTC(y, m - 1, d);
  // Sydney is UTC+11 in daylight time and UTC+10 otherwise.
  for (const offset of [11, 10]) {
    const candidate = new Date(midnightUtc - offset * HOUR);
    const here = sydneyDay(candidate.toISOString());
    const before = sydneyDay(new Date(candidate.getTime() - 1).toISOString());
    if (here === ymd && before !== ymd) return candidate.toISOString();
  }
  // Not reachable for real dates. Fall back to the conservative UTC+10 start.
  return new Date(midnightUtc - 10 * HOUR).toISOString();
}
