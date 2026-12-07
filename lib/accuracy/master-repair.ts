// Rule for the version-metadata repair of masters/save (round 5, R5-1).
export const REPAIR_WINDOW_MS = 10 * 60 * 1000;

export type RepairVersionRow = { version: number; source: string; created_at: string } | null;

/**
 * A repair only completes the metadata of the version that was just written by the failed
 * save: it must be the current version, still labelled 'upload' and created in the last 10 minutes.
 */
export function canRepairVersion(input: {
  currentVersion: number;
  repairVersion: number;
  versionRow: RepairVersionRow;
  now: Date;
}): boolean {
  const { currentVersion, repairVersion, versionRow, now } = input;
  if (currentVersion !== repairVersion) return false;
  if (!versionRow || versionRow.version !== repairVersion) return false;
  if (versionRow.source !== "upload") return false;
  const created = Date.parse(versionRow.created_at);
  if (!Number.isFinite(created)) return false;
  const age = now.getTime() - created;
  // A minute of clock skew between the database and this server is tolerated.
  return age >= -60_000 && age <= REPAIR_WINDOW_MS;
}
