// Check registry: what the shims need to know about the checks the page has loaded.
// One check is current at a time on each page; the disputes page may load several, so
// entries are kept by check number and looked up by master file name for the save path.
import { instancesFromJson, hasXmlWindowMarker, isDashboardDownloadPair } from "@/lib/accuracy/compare/grade";
import { jsonEventsToInstances, playerNumberMapFromReport } from "@/lib/accuracy/compare/json-adapter";
import { isAflSport } from "@/lib/accuracy/sports";
import { aflGradeLabel, groupFor } from "@/lib/accuracy/stat-catalog";
import type { CheckPayload } from "@/lib/accuracy/compare-data/types";
import type { Instance } from "@/lib/accuracy/compare/xml-compare";
import { setPortState } from "./port-state";

export type CatalogEntry = { statTypeCode: string; statTypeName: string };

export type RegistryEntry = {
  checkNo: number;
  resultId: string;
  itemId: string;
  /** Version of the master the page shows (the expected_version of the next save). */
  version: number;
  masterJson: string;
  masterFileName: string | null;
  sportKey: string | null;
  scopeCodes: string[];
  statCatalog: Map<string, CatalogEntry>;
  siblings: { count: number; analysts: string[] };
  anchored: boolean;
  stale: boolean;
  isAdmin: boolean;
  isOwner: boolean;
  /** Set when the re-fetch after a save failed. The next save re-fetches first. */
  needsReload: boolean;
  masterSaved: boolean;
  /** Master and learner are both legacy dashboard downloads, so both get the XML window (as gradeJsonPair). */
  downloadPair: boolean;
};

const entries = new Map<number, RegistryEntry>();
let currentNo: number | null = null;

export function resetRegistry(): void {
  entries.clear();
  currentNo = null;
}

export function currentEntry(): RegistryEntry | null {
  return currentNo != null ? (entries.get(currentNo) ?? null) : null;
}

export function entryByCheckNo(n: number): RegistryEntry | null {
  return entries.get(n) ?? null;
}

const key = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/** The entry for a master file name: the current check if it matches, else the newest match. */
export function entryForFile(fileName: string | null | undefined): RegistryEntry | null {
  const cur = currentEntry();
  if (cur && key(cur.masterFileName) === key(fileName)) return cur;
  let found: RegistryEntry | null = null;
  for (const e of entries.values()) if (key(e.masterFileName) === key(fileName)) found = e;
  return found;
}

type EventLike = { uid?: unknown; statTypeCode?: string; statTypeName?: string };

function eventsOf(json: string | null): EventLike[] {
  if (!json) return [];
  try {
    const p = JSON.parse(json.replace(/^\uFEFF/, "")) as { allStatistics?: EventLike[] };
    return Array.isArray(p.allStatistics) ? p.allStatistics : [];
  } catch {
    return [];
  }
}

function adapterOptions(sportKey: string | null, report: unknown) {
  return {
    playerNumberByUid: playerNumberMapFromReport(report as Parameters<typeof playerNumberMapFromReport>[0]),
    ...(isAflSport(sportKey)
      ? {
          mapStatName: (name: string, code?: string) => aflGradeLabel(code, name),
          mapCategory: (ev: { statTypeCode?: string }) => groupFor(sportKey, ev.statTypeCode),
        }
      : {}),
  };
}

/**
 * Canonical stat label (lower case) to the stored code and name, built from the stored events of
 * the master and learner files of this attempt. The edit modal's stat list is the stats present in
 * the two files, so every label it offers has an entry here.
 */
export function buildStatCatalog(
  masterJson: string | null,
  learnerJson: string | null,
  sportKey: string | null
): Map<string, CatalogEntry> {
  const out = new Map<string, CatalogEntry>();
  for (const json of [masterJson, learnerJson]) {
    if (!json) continue;
    let report: unknown = {};
    try {
      report = JSON.parse(json.replace(/^\uFEFF/, ""));
    } catch {
      continue;
    }
    const events = eventsOf(json) as Parameters<typeof jsonEventsToInstances>[0];
    const byUid = new Map<string, EventLike>();
    for (const e of events as EventLike[]) if (e.uid !== undefined && e.uid !== null) byUid.set(String(e.uid), e);
    for (const inst of jsonEventsToInstances(events, adapterOptions(sportKey, report))) {
      const ev = byUid.get(inst.id);
      if (!ev?.statTypeCode) continue;
      const k = inst.stat.trim().toLowerCase();
      if (!out.has(k)) out.set(k, { statTypeCode: ev.statTypeCode, statTypeName: ev.statTypeName ?? ev.statTypeCode });
    }
  }
  return out;
}

function toEntry(p: CheckPayload, viewer: { isAdmin: boolean; isOwner: boolean }, prev?: RegistryEntry): RegistryEntry {
  return {
    checkNo: p.check_no,
    resultId: p.result_id,
    itemId: p.item_id,
    version: p.master_version ?? p.current_master_version ?? 1,
    masterJson: p.xml_master ?? "",
    masterFileName: p.file_name_master,
    sportKey: p.sport_key,
    scopeCodes: p.scope.statCodes,
    statCatalog: buildStatCatalog(p.xml_master, p.xml_analyst, p.sport_key),
    siblings: p.siblings,
    anchored: p.anchored,
    stale: p.stale,
    isAdmin: viewer.isAdmin,
    isOwner: viewer.isOwner,
    needsReload: false,
    masterSaved: prev?.masterSaved ?? false,
    downloadPair: isDashboardDownloadPair(p.xml_master, p.xml_analyst),
  };
}

function publish(e: RegistryEntry, p: CheckPayload): void {
  setPortState({
    checkNo: e.checkNo,
    scope: p.scope,
    masterVersion: e.version,
    stale: e.stale,
    legacy: p.legacy,
    storedAccuracy: p.stored_accuracy,
    anchored: e.anchored,
    masterSaved: e.masterSaved,
    isAdmin: e.isAdmin,
  });
}

/** Registers a freshly loaded check and makes it current. masterSaved resets for another check. */
export function registerCheck(p: CheckPayload, viewer: { isAdmin: boolean; isOwner: boolean }): RegistryEntry {
  const prev = currentNo === p.check_no ? entries.get(p.check_no) : undefined;
  const e = toEntry(p, viewer, prev);
  entries.set(p.check_no, e);
  currentNo = p.check_no;
  publish(e, p);
  return e;
}

/** Replaces version, master, catalog, stale, siblings and anchored after a save. Keeps masterSaved. */
export function refreshCheck(p: CheckPayload, viewer: { isAdmin: boolean; isOwner: boolean }): RegistryEntry {
  const e = toEntry(p, viewer, entries.get(p.check_no));
  e.masterSaved = true;
  entries.set(p.check_no, e);
  publish(e, p);
  return e;
}

export function markNeedsReload(checkNo: number): void {
  const e = entries.get(checkNo);
  if (e) e.needsReload = true;
}

const MARKER_RE = /^\s*\{\s*"__lms_edited"\s*:\s*true/;

/**
 * Text to instances for the current check. The scope filter is applied to stored files. A text
 * written by the serialize shim (marker `__lms_edited`) is the page's own already scoped list, so
 * only the sport filter is applied to it.
 */
export function instancesFromRawText(raw: string | null | undefined): Instance[] {
  if (!raw) return [];
  if (!raw.trimStart().startsWith("{")) return [];
  const cur = currentEntry();
  const edited = MARKER_RE.test(raw);
  return instancesFromJson(raw, {
    sport: cur?.sportKey ?? null,
    codeScope: edited ? [] : (cur?.scopeCodes ?? []),
    // The edited text carries the __lms_edited key, so it takes the stored master's XML window marker.
    ...(edited ? { xmlWindow: hasXmlWindowMarker(cur?.masterJson) || !!cur?.downloadPair } : {}),
    // A legacy dashboard download pair is windowed on both sides, exactly as the server grade does.
    ...(!edited && cur?.downloadPair ? { xmlWindow: true } : {}),
  });
}

/** The stored master as instances, with the current scope. The base of an edit diff. */
export function storedMasterInstances(e: RegistryEntry): Instance[] {
  return instancesFromJson(e.masterJson, {
    sport: e.sportKey,
    codeScope: e.scopeCodes,
    ...(e.downloadPair ? { xmlWindow: true } : {}),
  });
}

/** Regrades the current attempt against the current master, then the caller reloads the page. */
export async function regradeCurrentAttempt(): Promise<void> {
  const e = currentEntry();
  if (!e) return;
  const res = await fetch("/api/admin/accuracy/masters/regrade", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ result_id: e.resultId }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Regrade failed (${res.status})`);
  }
}
