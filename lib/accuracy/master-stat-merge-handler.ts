// Route logic for POST masters/merge: add stat types of an old master to the current master of a check.
// "preview" writes nothing. "save" writes the merge as a new master version through saveMaster.
import type { SupabaseClient } from "@supabase/supabase-js";
import { fixtureUidFromFileName } from "./coder-api/file-name";
import { MAX_UPLOAD_BYTES } from "./master-json";
import { planStatMerge } from "./master-stat-merge";
import { saveMaster } from "./save-master";

export type MergeBody = {
  itemId: string;
  mode: "preview" | "save";
  oldJson: string;
  selected?: string[];
  offset?: number;
  expectedVersion?: number;
};
export type MergeHandlerResult = { status: number; body: Record<string, unknown> };
const res = (status: number, body: Record<string, unknown>): MergeHandlerResult => ({ status, body });

export async function handleMasterMerge(
  deps: { admin: SupabaseClient; userId: string; isAdmin: boolean },
  input: MergeBody
): Promise<MergeHandlerResult> {
  const { admin } = deps;
  if (!deps.isAdmin) return res(403, { error: "Forbidden" });
  if (Buffer.byteLength(input.oldJson, "utf8") > MAX_UPLOAD_BYTES) return res(413, { error: "The old master is larger than 4 MB" });

  const [{ data: cur }, { data: item }] = await Promise.all([
    admin.from("accuracy_item_masters").select("version, file_name, master_json").eq("item_id", input.itemId).maybeSingle(),
    admin.from("accuracy_items").select("sport_id, fixture_uid").eq("id", input.itemId).maybeSingle(),
  ]);
  const current = cur as { version: number; file_name: string; master_json: string } | null;
  if (!current) return res(404, { error: "This check has no master yet" });
  const itemRow = item as { sport_id: string | null; fixture_uid: number | null } | null;
  let sportKey: string | null = null;
  if (itemRow?.sport_id) {
    const { data: sport } = await admin.from("accuracy_sports").select("key").eq("id", itemRow.sport_id).maybeSingle();
    sportKey = (sport as { key: string } | null)?.key ?? null;
  }

  const plan = planStatMerge(current.master_json, input.oldJson, {
    sportKey,
    selected: input.selected,
    offset: input.offset,
  });
  if (!plan.ok) return res(422, { error: plan.error });

  const masterFixture = fixtureUidFromFileName(current.file_name);
  const { json, ...summary } = plan;
  const body = {
    ...summary,
    current_version: current.version,
    current_file: current.file_name,
    fixture_mismatch:
      masterFixture !== null && itemRow?.fixture_uid != null && masterFixture !== itemRow.fixture_uid
        ? { master: masterFixture, item: itemRow.fixture_uid }
        : null,
  };
  if (input.mode === "preview") return res(200, { ...body, saved: false });

  if (input.expectedVersion !== current.version) {
    return res(409, { error: "master_changed", currentVersion: current.version });
  }
  if (plan.needsOffset) {
    return res(409, { error: "offset_confirmation_required", timing: plan.timing });
  }
  if (plan.added.length === 0) return res(422, { error: "Nothing to add: no events were selected or all were duplicates" });
  const saved = await saveMaster(admin, { itemId: input.itemId, fileName: current.file_name, json, userId: deps.userId });
  if (!saved.ok) return res(500, { error: saved.error });
  return res(200, { ...body, saved: true, version: current.version + 1 });
}
