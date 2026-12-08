// Shared types and pure planning for the manual table import of master JSON. No I/O.
// A row is one accuracy check plus the JSON the admin chose for it. Nothing is matched by id,
// uid or file name.
export type RowStatus = "valid" | "invalid" | "will_replace" | "saved" | "failed";
export type RowInput = {
  itemId: string;
  fileName: string;
  text: string;
  /** The admin ticked "replace" for this row. Needed before an existing master is overwritten. */
  confirmReplace?: boolean;
  /** Mark the master "from SportsCode XML (per-stat windows)". Left out keeps the file as it is. */
  xmlWindow?: boolean;
};
export type RowOutcome = {
  itemId: string;
  status: RowStatus;
  fileName: string;
  eventCount?: number;
  /** File name of the master the check has today, or null. */
  currentFile?: string | null;
  /** Why the row is invalid or failed. */
  reason?: string;
};
/** Most rows one request accepts. */
export const MAX_ROWS_PER_REQUEST = 50;
/**
 * What a row with valid JSON does: "valid" for a check without a master, "will_replace" for one
 * with a master that has not been confirmed. Only "valid" and confirmed rows are written.
 */
export function planRow(input: { currentFile: string | null; confirmReplace: boolean }): {
  status: "valid" | "will_replace";
  write: boolean;
} {
  if (input.currentFile === null) return { status: "valid", write: true };
  return { status: "will_replace", write: input.confirmReplace };
}
