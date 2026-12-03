// Reads an uploaded master JSON report on the server: checks it parses into
// graded events and lists the stat labels in it. The labels are the same
// `Instance.stat` values the grading code filters on.
import { instancesFromJson } from "./compare/grade";

/** Vercel route bodies are limited to about 4.5 MB. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

export type MasterJsonInfo =
  | { ok: true; json: string; eventCount: number; stats: string[] }
  | { ok: false; error: string };

export function parseMasterJson(text: string): MasterJsonInfo {
  const trimmed = text.replace(/^\uFEFF/, "");
  if (!trimmed.trimStart().startsWith("{")) {
    return { ok: false, error: "The file is not a JSON report" };
  }
  try {
    JSON.parse(trimmed);
  } catch {
    return { ok: false, error: "The file is not valid JSON" };
  }
  const instances = instancesFromJson(trimmed);
  if (instances.length === 0) {
    return { ok: false, error: "The report has no events in allStatistics" };
  }
  const stats = [...new Set(instances.map((i) => i.stat))]
    .filter((s) => s.trim().length > 0)
    .sort((a, b) => a.localeCompare(b));
  // `json` is the text to store: the upload without a byte order mark.
  return { ok: true, json: trimmed, eventCount: instances.length, stats };
}


