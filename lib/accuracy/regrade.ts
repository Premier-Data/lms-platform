// Regrading attempts against a master version. Server only (admin client).
//   regradeResult  one attempt, one UPDATE that writes the summary and the version together
//   regradeBatch   the only multi-attempt entry point: bounded, cursor based
import type { SupabaseClient } from "@supabase/supabase-js";
import { gradeAttempt, type SummaryColumns } from "./grade-attempt";

export const DEFAULT_BATCH_LIMIT = 25;
export const MAX_BATCH_LIMIT = 50;
export const BATCH_BUDGET_MS = 20_000;

export type VersionRow = {
  id: string;
  version: number;
  file_name: string;
  master_json: string;
};

export type RegradeOutcome = { ok: true; columns: SummaryColumns } | { ok: false; error: string };

type ResultRow = {
  id: string;
  step_id: string;
  tolerance: number;
  stats_compared: string[] | null;
  sport_id: string | null;
};

async function sportKeyFor(admin: SupabaseClient, row: ResultRow): Promise<string | null> {
  let sportId = row.sport_id;
  if (!sportId) {
    const { data: step } = await admin
      .from("path_accuracy_steps")
      .select("item_id")
      .eq("id", row.step_id)
      .maybeSingle();
    if (!step) return null;
    const { data: item } = await admin
      .from("accuracy_items")
      .select("sport_id")
      .eq("id", (step as { item_id: string }).item_id)
      .maybeSingle();
    sportId = (item as { sport_id: string | null } | null)?.sport_id ?? null;
  }
  if (!sportId) return null;
  const { data: sport } = await admin.from("accuracy_sports").select("key").eq("id", sportId).maybeSingle();
  return (sport as { key: string } | null)?.key ?? null;
}

/** Regrades one attempt against `version`, using the attempt's stored stats_compared. */
export async function regradeResult(
  admin: SupabaseClient,
  resultId: string,
  version: VersionRow
): Promise<RegradeOutcome> {
  const { data: row, error } = await admin
    .from("accuracy_results")
    .select("id, step_id, tolerance, stats_compared, sport_id")
    .eq("id", resultId)
    .maybeSingle();
  if (error || !row) return { ok: false, error: error?.message ?? "attempt not found" };
  const result = row as ResultRow;
  const { data: file } = await admin
    .from("accuracy_result_files")
    .select("learner_json")
    .eq("result_id", resultId)
    .maybeSingle();
  const learnerJson = (file as { learner_json: string } | null)?.learner_json;
  if (!learnerJson) return { ok: false, error: "learner file missing" };
  const sportKey = await sportKeyFor(admin, result);
  const graded = gradeAttempt({
    masterJson: version.master_json,
    learnerJson,
    tolerance: result.tolerance,
    masterFileName: version.file_name,
    sportKey,
    statCodes: result.stats_compared ?? [],
  });
  if (!graded) return { ok: false, error: "no gradeable events" };
  const { error: upError } = await admin
    .from("accuracy_results")
    .update({
      ...graded.columns,
      master_file_name: version.file_name,
      master_version_id: version.id,
      graded_with_version: version.version,
      regraded_at: new Date().toISOString(),
    })
    .eq("id", resultId);
  if (upError) return { ok: false, error: upError.message };
  return { ok: true, columns: graded.columns };
}

export type BatchOptions = {
  limit?: number;
  afterId?: string | null;
  now?: () => number;
  budgetMs?: number;
};

export type BatchResult = {
  updated: number;
  failed: number;
  remaining: number;
  nextAfterId: string | null;
};

/** The current master version row of an item, or null. */
export async function currentVersionRow(admin: SupabaseClient, itemId: string): Promise<VersionRow | null> {
  const { data: master } = await admin
    .from("accuracy_item_masters")
    .select("version")
    .eq("item_id", itemId)
    .maybeSingle();
  if (!master) return null;
  const { data: v } = await admin
    .from("accuracy_master_versions")
    .select("id, version, file_name, master_json")
    .eq("item_id", itemId)
    .eq("version", (master as { version: number }).version)
    .maybeSingle();
  return (v as VersionRow | null) ?? null;
}

/** Number of attempts of the item that are not on the given version. */
export async function countStale(
  admin: SupabaseClient,
  stepIds: string[],
  versionId: string,
  afterId?: string | null
): Promise<number> {
  if (stepIds.length === 0) return 0;
  let q = admin
    .from("accuracy_results")
    .select("id", { count: "exact", head: true })
    .in("step_id", stepIds)
    .or(`master_version_id.is.null,master_version_id.neq.${versionId}`);
  if (afterId) q = q.gt("id", afterId);
  const { count } = await q;
  return count ?? 0;
}

export async function stepIdsOfItem(admin: SupabaseClient, itemId: string): Promise<string[]> {
  const { data } = await admin.from("path_accuracy_steps").select("id").eq("item_id", itemId);
  return ((data ?? []) as { id: string }[]).map((s) => s.id);
}

/**
 * Regrades one bounded batch of stale attempts of an item. The cursor moves past a failed
 * attempt, so a caller that loops until `remaining` is 0 always converges.
 */
export async function regradeBatch(
  admin: SupabaseClient,
  itemId: string,
  opts: BatchOptions = {}
): Promise<BatchResult> {
  const limit = Math.min(Math.max(Math.floor(opts.limit ?? DEFAULT_BATCH_LIMIT), 1), MAX_BATCH_LIMIT);
  const now = opts.now ?? Date.now;
  const budget = opts.budgetMs ?? BATCH_BUDGET_MS;
  const started = now();
  const version = await currentVersionRow(admin, itemId);
  if (!version) return { updated: 0, failed: 0, remaining: 0, nextAfterId: opts.afterId ?? null };
  const stepIds = await stepIdsOfItem(admin, itemId);
  if (stepIds.length === 0) return { updated: 0, failed: 0, remaining: 0, nextAfterId: opts.afterId ?? null };

  let q = admin
    .from("accuracy_results")
    .select("id")
    .in("step_id", stepIds)
    .or(`master_version_id.is.null,master_version_id.neq.${version.id}`)
    .order("id", { ascending: true })
    .limit(limit);
  if (opts.afterId) q = q.gt("id", opts.afterId);
  const { data } = await q;
  const ids = ((data ?? []) as { id: string }[]).map((r) => r.id);

  let updated = 0;
  let failed = 0;
  let cursor: string | null = opts.afterId ?? null;
  for (const id of ids) {
    if (now() - started >= budget) break;
    const r = await regradeResult(admin, id, version);
    if (r.ok) updated += 1;
    else {
      failed += 1;
      console.error("regrade failed", id, r.error);
    }
    cursor = id;
  }
  const remaining = await countStale(admin, stepIds, version.id, cursor);
  return { updated, failed, remaining, nextAfterId: cursor };
}
