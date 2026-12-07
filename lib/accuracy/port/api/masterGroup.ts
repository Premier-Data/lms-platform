// Shim for the dashboard masterGroup helpers. The LMS holds one master per item and has no coder table.
/** Copy of the dashboard function (snippet drift test): trim and lower case. */
export function masterKey(name: string | null | undefined): string {
  return (name ?? "").trim().toLowerCase();
}

export interface MasterCoderRow {
  id: number;
  created_at: string;
  master_analyst_name: string | null;
  file_name_master: string | null;
  deleted_at?: string | null;
  video_url?: string | null;
}

export function resolveMasterCoder(
  _rows: readonly MasterCoderRow[],
  _masterName: string | null | undefined,
  _savedCoder?: string | null
): string | null {
  return null;
}

export function resolveMasterVideoUrl(
  _rows: readonly MasterCoderRow[],
  _masterName: string | null | undefined,
  savedVideoUrl?: string | null
): string | null {
  return savedVideoUrl?.trim() || null;
}
