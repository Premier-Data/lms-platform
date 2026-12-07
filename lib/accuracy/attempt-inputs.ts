// Everything needed to grade or compare one stored attempt. Server only (admin client).
import type { SupabaseClient } from "@supabase/supabase-js";

export type AttemptRow = {
  id: string;
  check_no: number;
  step_id: string;
  user_id: string;
  tolerance: number | null;
  stats_compared: string[] | null;
  sport_id: string | null;
  master_version_id: string | null;
  master_file_name: string | null;
};

export type AttemptInputs = {
  itemId: string;
  masterJson: string;
  masterFileName: string | null;
  learnerJson: string;
  sportKey: string | null;
  statCodes: string[];
  tolerance: number;
};

export const ATTEMPT_COLUMNS =
  "id, check_no, step_id, user_id, tolerance, stats_compared, sport_id, master_version_id, master_file_name";

export async function itemIdOfStep(admin: SupabaseClient, stepId: string): Promise<string | null> {
  const { data } = await admin.from("path_accuracy_steps").select("item_id").eq("id", stepId).maybeSingle();
  return (data as { item_id: string } | null)?.item_id ?? null;
}

/** The attempt's stored inputs, with the master of the version it was graded against. */
export async function loadAttemptInputs(admin: SupabaseClient, row: AttemptRow): Promise<AttemptInputs | null> {
  const itemId = await itemIdOfStep(admin, row.step_id);
  if (!itemId) return null;
  const { data: file } = await admin
    .from("accuracy_result_files")
    .select("learner_json")
    .eq("result_id", row.id)
    .maybeSingle();
  const learnerJson = (file as { learner_json: string } | null)?.learner_json;
  if (!learnerJson) return null;
  let masterJson: string | null = null;
  let masterFileName: string | null = row.master_file_name;
  if (row.master_version_id) {
    const { data: v } = await admin
      .from("accuracy_master_versions")
      .select("master_json, file_name")
      .eq("id", row.master_version_id)
      .maybeSingle();
    if (v) {
      masterJson = (v as { master_json: string }).master_json;
      masterFileName = (v as { file_name: string }).file_name;
    }
  } else {
    const { data: m } = await admin
      .from("accuracy_item_masters")
      .select("master_json, file_name")
      .eq("item_id", itemId)
      .maybeSingle();
    if (m) {
      masterJson = (m as { master_json: string }).master_json;
      masterFileName = (m as { file_name: string }).file_name;
    }
  }
  if (!masterJson) return null;
  let sportId = row.sport_id;
  if (!sportId) {
    const { data: item } = await admin.from("accuracy_items").select("sport_id").eq("id", itemId).maybeSingle();
    sportId = (item as { sport_id: string | null } | null)?.sport_id ?? null;
  }
  let sportKey: string | null = null;
  if (sportId) {
    const { data: sport } = await admin.from("accuracy_sports").select("key").eq("id", sportId).maybeSingle();
    sportKey = (sport as { key: string } | null)?.key ?? null;
  }
  return {
    itemId,
    masterJson,
    masterFileName,
    learnerJson,
    sportKey,
    statCodes: row.stats_compared ?? [],
    tolerance: row.tolerance ?? 3,
  };
}
