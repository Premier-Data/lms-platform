// Reads an uploaded master JSON report on the server: checks it parses into
// graded events and lists the stat labels in it. The labels are the same
// `Instance.stat` values the grading code filters on.
import { instancesFromJson } from "./compare/grade";
import { defaultMapStatName } from "./compare/json-adapter";
import { isAflSport } from "./sports";
import { withXmlWindow } from "./master-window";
import { isMarkerCode } from "./stat-catalog";

/** Vercel route bodies are limited to about 4.5 MB. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

export type FoundStat = { code: string; name: string; count: number };

export type MasterJsonInfo =
  | {
      ok: true;
      json: string;
      eventCount: number;
      stats: string[];
      /** Stat codes in the file for the sport given to parseMasterJson (markers left out). */
      statsFound: FoundStat[];
    }
  | { ok: false; error: string };

/**
 * Stat codes in a report, with a display name and event count. Markers of the
 * sport are left out. Aussie Rules names are the most common statTypeName of
 * the code; other sports use the dashboard naming (defaultMapStatName). Codes
 * the catalog does not know are returned too, so they can be added.
 */
export function extractStats(text: string, sportKey: string | null | undefined): FoundStat[] {
  let events: { statTypeCode?: string; statTypeName?: string }[] = [];
  try {
    const parsed = JSON.parse(text.replace(/^\uFEFF/, "")) as { allStatistics?: unknown };
    if (Array.isArray(parsed.allStatistics)) events = parsed.allStatistics;
  } catch {
    return [];
  }
  const byCode = new Map<string, { code: string; count: number; names: Map<string, number> }>();
  for (const e of events) {
    const code = (e?.statTypeCode ?? "").trim();
    if (!code || isMarkerCode(sportKey, code)) continue;
    const key = code.toLowerCase();
    const entry = byCode.get(key) ?? { code, count: 0, names: new Map<string, number>() };
    entry.count += 1;
    const name = (e.statTypeName ?? "").trim();
    if (name) entry.names.set(name, (entry.names.get(name) ?? 0) + 1);
    byCode.set(key, entry);
  }
  return [...byCode.values()]
    .map((e) => {
      const common = [...e.names.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
      const name = isAflSport(sportKey)
        ? (common ?? e.code)
        : defaultMapStatName(common ?? "", e.code) || e.code;
      return { code: e.code, name, count: e.count };
    })
    .sort((x, y) => x.code.localeCompare(y.code));
}

/**
 * `opts.xmlWindow` true or false sets or clears the "master from SportsCode XML (per-stat windows)" marker
 * in the stored text. Left undefined, the upload keeps whatever marker it carries (none by default).
 */
export function parseMasterJson(text: string, sportKey?: string | null, opts: { xmlWindow?: boolean } = {}): MasterJsonInfo {
  let trimmed = text.replace(/^\uFEFF/, "");
  if (!trimmed.trimStart().startsWith("{")) {
    return { ok: false, error: "The file is not a JSON report" };
  }
  try {
    JSON.parse(trimmed);
  } catch {
    return { ok: false, error: "The file is not valid JSON" };
  }
  if (opts.xmlWindow !== undefined) trimmed = withXmlWindow(trimmed, opts.xmlWindow);
  const instances = instancesFromJson(trimmed);
  if (instances.length === 0) {
    return { ok: false, error: "The report has no events in allStatistics" };
  }
  const stats = [...new Set(instances.map((i) => i.stat))]
    .filter((s) => s.trim().length > 0)
    .sort((a, b) => a.localeCompare(b));
  // `json` is the text to store: the upload without a byte order mark.
  return {
    ok: true,
    json: trimmed,
    eventCount: instances.length,
    stats,
    statsFound: extractStats(trimmed, sportKey),
  };
}


