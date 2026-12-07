// Shim for the dashboard's lib/api/accuracyChecks. Reads go to /api/accuracy/checks, a master
// save sends edits to /api/admin/accuracy/masters/save and then regrades the other attempts.
import { instancesFromRawText, currentEntry, entryForFile, markNeedsReload, refreshCheck, registerCheck, storedMasterInstances } from "../registry";
import { bt, btOr } from "../i18n-bridge";
import type { CategoryBreakdown, Instance, TeamBreakdown } from "@/lib/accuracy/compare/xml-compare";
import type { CheckMeta, CheckPayload, CheckResponse, SaveResponse } from "@/lib/accuracy/compare-data/types";
import { computeMasterEdits } from "../master-edits";
import { ApiError, NotSupportedInLms, apiJson, jsonInit } from "./http";
import { getAllDisputesWithMeta } from "./disputes";

export { NotSupportedInLms };

export function instancesFromRaw(raw: string | null | undefined): Instance[] {
  return instancesFromRawText(raw);
}

export type CheckCategory = "full_game" | "specific_stats" | "golden_accuracy";

export const CHECK_CATEGORY_LABELS: Record<CheckCategory, string> = {
  get full_game() {
    return bt("shim.check_full_game");
  },
  get specific_stats() {
    return bt("shim.check_specific_stats");
  },
  get golden_accuracy() {
    return bt("shim.check_golden_accuracy");
  },
};

export const CHECK_CATEGORY_OPTIONS: readonly CheckCategory[] = ["full_game", "specific_stats", "golden_accuracy"];

export interface AccuracyCheck {
  id: number;
  created_at: string;
  analyst_name: string;
  master_analyst_name: string | null;
  match_label: string | null;
  file_name_master: string | null;
  file_name_analyst: string | null;
  tolerance: number | null;
  accuracy: number;
  master_total: number;
  analyst_total: number;
  exact: number;
  wrong_stat: number;
  wrong_player: number;
  wrong_team: number;
  missed: number;
  extra: number;
  avg_time_drift: number;
  category_breakdown: CategoryBreakdown[] | null;
  team_breakdown: TeamBreakdown[] | null;
  xml_master: string | null;
  xml_analyst: string | null;
  video_url: string | null;
  sport: string | null;
  category: CheckCategory | null;
  player_accuracy: null;
  deleted_at: string | null;
  deleted_by: string | null;
  /** LMS extras from the check route. The copied pages ignore them. */
  result_id?: string;
  master_version?: number | null;
  current_master_version?: number | null;
  stale?: boolean;
  legacy?: boolean;
  anchored?: boolean;
}

export type AccuracyCheckMeta = Omit<AccuracyCheck, "xml_master" | "xml_analyst">;

export interface SavedMaster {
  checkId: number;
  fileName: string;
  videoUrl: string | null;
}

export interface MasterCoderRow {
  id: number;
  created_at: string;
  master_analyst_name: string | null;
  file_name_master: string | null;
  deleted_at?: string | null;
  video_url?: string | null;
}

export interface PropagateMasterResult {
  updated: number;
  failed: number;
  analysts: string[];
  matchedNames: string[];
}

export interface UpdateCheckAndPropagateResult {
  check: AccuracyCheck;
  siblingsUpdated: number;
  siblingsFailed: number;
  analysts: string[];
  nameChanged: boolean;
}

const unsupported = (what: string) => {
  throw new NotSupportedInLms(what);
};

// Saving and updating checks happen in the Grade page of the LMS.
export async function saveAccuracyCheck(_input: unknown): Promise<AccuracyCheck> {
  return unsupported("Saving a check");
}
export async function updateAccuracyCheck(_input: unknown): Promise<AccuracyCheck> {
  return unsupported("Updating a check");
}
export async function updateCheckAndPropagateMaster(_input: unknown): Promise<UpdateCheckAndPropagateResult> {
  return unsupported("Updating a check");
}
export async function getSavedMasterXml(_checkId: number): Promise<string | null> {
  return unsupported("Loading a saved master");
}

export async function getSavedMasters(): Promise<SavedMaster[]> {
  return [];
}
export async function getMasterCoderRows(): Promise<MasterCoderRow[]> {
  return [];
}

export async function getAccuracyCheckById(checkNo: number): Promise<AccuracyCheck | null> {
  const res = await fetch(`/api/accuracy/checks/${encodeURIComponent(String(checkNo))}`, { cache: "no-store" });
  if (res.status === 404) return null;
  const body = (await res.json().catch(() => ({}))) as Partial<CheckResponse> & { error?: string };
  if (!res.ok || !body.check || !body.viewer) {
    throw new Error(body.error ?? btOr("shim.could_not_load_check", "Could not load this check"));
  }
  registerCheck(body.check, body.viewer);
  return body.check as unknown as AccuracyCheck;
}

export async function getMasterCheckSiblings(fileName: string): Promise<{ count: number; analysts: string[] }> {
  return entryForFile(fileName)?.siblings ?? { count: 1, analysts: [] };
}

export async function getAccuracyChecksMeta(): Promise<AccuracyCheckMeta[]> {
  try {
    const { checks } = await getAllDisputesWithMeta();
    return checks as unknown as AccuracyCheckMeta[];
  } catch {
    return [];
  }
}

export type { CheckMeta, CheckPayload };

async function save(body: Record<string, unknown>): Promise<SaveResponse> {
  try {
    return await apiJson<SaveResponse>("/api/admin/accuracy/masters/save", jsonInit("POST", body));
  } catch (e) {
    if (e instanceof ApiError && e.status === 409 && e.code === "master_changed") {
      throw new Error(btOr("shim.master_changed", "The master changed. Reload the check and try again."));
    }
    if (e instanceof ApiError && e.status === 409 && e.code === "repair_not_applicable") {
      throw new Error(btOr("shim.repair_not_applicable", "The version note could not be completed. Reload the check and try again."));
    }
    throw e;
  }
}

async function refetch(checkNo: number, viewer: { isAdmin: boolean; isOwner: boolean }): Promise<boolean> {
  try {
    const body = await apiJson<CheckResponse>(`/api/accuracy/checks/${checkNo}`);
    refreshCheck(body.check, viewer);
    return true;
  } catch (e) {
    console.error("registry refresh failed", e);
    markNeedsReload(checkNo);
    return false;
  }
}

/**
 * Applies the page's master edits to the stored master as a new version, then regrades the other
 * attempts of the item. The raw text is never sent: the shim sends the edits that differ from the
 * stored master. A 500 version_metadata_failed is retried once with repair_version only.
 */
export async function propagateMasterCorrection(
  fileName: string,
  raw: string,
  opts?: { disputeId?: number; excludeId?: number }
): Promise<PropagateMasterResult> {
  const entry = entryForFile(fileName);
  if (!entry) throw new NotSupportedInLms("Saving this master");
  const viewer = { isAdmin: entry.isAdmin, isOwner: entry.isOwner };
  if (entry.needsReload && !(await refetch(entry.checkNo, viewer))) {
    throw new Error(btOr("shim.reload_check", "Reload the check and try again"));
  }
  const fresh = entryForFile(fileName) ?? entry;
  const edits = computeMasterEdits(storedMasterInstances(fresh), instancesFromRawText(raw), fresh.statCatalog);
  if (instancesFromRawText(raw).length === 0) {
    throw new Error(btOr("shim.master_empty", "Master has no instances; nothing was changed."));
  }
  const base = {
    item_id: fresh.itemId,
    result_id: fresh.resultId,
    scope_codes: fresh.scopeCodes,
    ...(opts?.disputeId != null ? { dispute_id: opts.disputeId } : {}),
  };
  let res: SaveResponse;
  try {
    res = await save({ ...base, expected_version: fresh.version, edits });
  } catch (e) {
    if (e instanceof ApiError && e.status === 500 && e.code === "version_metadata_failed" && typeof e.body.version === "number") {
      // One retry that only completes the version note. No edits and no expected_version.
      res = await save({ ...base, repair_version: e.body.version });
    } else throw e;
  }
  if (res.unchanged) return { updated: 0, failed: 0, analysts: [], matchedNames: [] };

  await refetch(fresh.checkNo, viewer);

  let updated = res.regradedResult?.updated ?? 0;
  let failed = res.regradedResult?.failed ?? 0;
  let after: string | null = null;
  let remaining = res.staleRemaining;
  while (remaining > 0) {
    const step: { updated: number; failed: number; remaining: number; nextAfterId: string | null } = await apiJson(
      "/api/admin/accuracy/masters/regrade",
      jsonInit("POST", { item_id: fresh.itemId, ...(after ? { after_id: after } : {}) })
    );
    updated += step.updated;
    failed += step.failed;
    remaining = step.remaining;
    if (step.nextAfterId === after && step.updated + step.failed === 0) break;
    after = step.nextAfterId;
  }
  return { updated, failed, analysts: fresh.siblings.analysts, matchedNames: [fileName] };
}

export function currentCheckNo(): number | null {
  return currentEntry()?.checkNo ?? null;
}
