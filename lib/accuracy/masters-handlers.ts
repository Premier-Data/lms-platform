// Route logic for POST masters/save and POST masters/regrade (admin only).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Viewer } from "./auth";
import { itemIdOfStep } from "./attempt-inputs";
import { DISPUTE_COLUMNS } from "./disputes/dispute-dto";
import { notificationText, sendNotifications, type Notifier } from "./disputes/notify";
import { parsePositiveInt } from "./http";
import { applyMasterEdits, isAnchored, type MasterEdits } from "./master-merge";
import { canRepairVersion } from "./master-repair";
import {
  MAX_BATCH_LIMIT,
  countStale,
  currentVersionRow,
  regradeBatch,
  regradeResult,
  stepIdsOfItem,
  type VersionRow,
} from "./regrade";
import { isUuid } from "./structure";

export type HandlerResult = { status: number; body: Record<string, unknown> };
const res = (status: number, body: Record<string, unknown>): HandlerResult => ({ status, body });
const err = (status: number, error: string, extra: Record<string, unknown> = {}) => res(status, { error, ...extra });

export type SaveDeps = { admin: SupabaseClient; viewer: Viewer; notify: Notifier; now?: Date };

const MAX_EDITS = 500;
const isStr = (v: unknown): v is string => typeof v === "string";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isStrMax = (v: unknown) => isStr(v) && v.length <= 200;
const isNum = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const uidOk = (u: unknown) => isStr(u) && u.length >= 1 && u.length <= 120;
/** Type check of the editable fields, shared by fixed and added events. A present field must be well typed. */
function fieldsOk(e: Record<string, unknown>): boolean {
  for (const k of ["statTypeCode", "statTypeName", "playerName", "teamName"]) {
    if (e[k] !== undefined && !isStrMax(e[k])) return false;
  }
  if (e.playerNumber !== undefined && e.playerNumber !== null && !isNum(e.playerNumber)) return false;
  if (e.relativeTime !== undefined && !isNum(e.relativeTime)) return false;
  return true;
}
const validFix = (f: unknown) => isObj(f) && uidOk(f.uid) && fieldsOk(f);
const validAdded = (a: unknown) =>
  isObj(a) && uidOk(a.uid) && fieldsOk(a) && isStrMax(a.statTypeCode) && isStrMax(a.statTypeName) && isNum(a.relativeTime);

type ParsedSave = {
  itemId: string;
  expectedVersion: number | null;
  repairVersion: number | null;
  edits: MasterEdits | null;
  scopeCodes: string[];
  resultId: string | null;
  disputeId: number | null;
  reason: string | null;
  fileName: string | null;
};

function parseSave(body: Record<string, unknown>): ParsedSave | HandlerResult {
  if (!isUuid(body.item_id)) return err(400, "invalid_item_id");
  const repairVersion = body.repair_version === undefined ? null : parsePositiveInt(body.repair_version);
  if (body.repair_version !== undefined && repairVersion == null) return err(400, "invalid_repair_version");
  let expectedVersion: number | null = null;
  let edits: MasterEdits | null = null;
  if (repairVersion == null) {
    expectedVersion = parsePositiveInt(body.expected_version);
    if (expectedVersion == null) return err(400, "invalid_expected_version");
    const e = body.edits as Record<string, unknown> | undefined;
    if (!e || typeof e !== "object") return err(400, "invalid_edits");
    const { fixed, removed, added } = e;
    if (!Array.isArray(fixed) || !Array.isArray(removed) || !Array.isArray(added)) return err(400, "invalid_edits");
    if (fixed.length > MAX_EDITS || removed.length > MAX_EDITS || added.length > MAX_EDITS) return err(400, "too_many_edits");
    if (!removed.every(uidOk)) return err(400, "invalid_edits");
    if (!fixed.every(validFix)) return err(400, "invalid_edits");
    if (!added.every(validAdded)) return err(400, "invalid_edits");
    edits = { fixed, removed, added } as MasterEdits;
  }
  const scope = body.scope_codes ?? [];
  if (!Array.isArray(scope) || scope.length > 200 || !scope.every((s) => isStr(s) && s.length <= 100)) {
    return err(400, "invalid_scope_codes");
  }
  const resultId = body.result_id === undefined ? null : isUuid(body.result_id) ? body.result_id : undefined;
  if (resultId === undefined) return err(400, "invalid_result_id");
  const disputeId = body.dispute_id === undefined ? null : parsePositiveInt(body.dispute_id);
  if (body.dispute_id !== undefined && disputeId == null) return err(400, "invalid_dispute_id");
  const reason = body.reason === undefined ? null : isStr(body.reason) && body.reason.length <= 500 ? body.reason.trim() : undefined;
  if (reason === undefined) return err(400, "invalid_reason");
  const fileName = body.file_name === undefined ? null : isStr(body.file_name) && body.file_name.trim() && body.file_name.length <= 200 ? body.file_name.trim() : undefined;
  if (fileName === undefined) return err(400, "invalid_file_name");
  return {
    itemId: body.item_id,
    expectedVersion,
    repairVersion,
    edits,
    scopeCodes: scope as string[],
    resultId,
    disputeId,
    reason: reason || null,
    fileName,
  };
}

async function sportKeyOfItem(admin: SupabaseClient, itemId: string): Promise<string | null> {
  const { data: item } = await admin.from("accuracy_items").select("sport_id").eq("id", itemId).maybeSingle();
  const sportId = (item as { sport_id: string | null } | null)?.sport_id;
  if (!sportId) return null;
  const { data: sport } = await admin.from("accuracy_sports").select("key").eq("id", sportId).maybeSingle();
  return (sport as { key: string } | null)?.key ?? null;
}

async function versionRowOf(admin: SupabaseClient, itemId: string, version: number) {
  const { data } = await admin
    .from("accuracy_master_versions")
    .select("id, version, file_name, master_json, source, created_at")
    .eq("item_id", itemId)
    .eq("version", version)
    .maybeSingle();
  return (data as (VersionRow & { source: string; created_at: string }) | null) ?? null;
}

/** Steps 7 and 8: regrade the viewed attempt and close the linked dispute. */
async function finish(
  deps: SaveDeps,
  p: ParsedSave,
  versionRow: VersionRow,
  version: number
): Promise<HandlerResult> {
  const { admin, viewer } = deps;
  const stepIds = await stepIdsOfItem(admin, p.itemId);

  let regradedResult: { updated: number; failed: number } | null = null;
  if (p.resultId) {
    const { data: r } = await admin.from("accuracy_results").select("id, step_id").eq("id", p.resultId).maybeSingle();
    const row = r as { step_id: string } | null;
    if (row && stepIds.includes(row.step_id)) {
      const out = await regradeResult(admin, p.resultId, versionRow);
      if (!out.ok) console.error("regrade of the viewed attempt failed", out.error);
      regradedResult = { updated: out.ok ? 1 : 0, failed: out.ok ? 0 : 1 };
    }
  }

  let dispute: "confirmed" | "unchanged" | null = null;
  if (p.disputeId != null) {
    dispute = "unchanged";
    const { data: d } = await admin
      .from("accuracy_disputes")
      .select(`${DISPUTE_COLUMNS}, raised_by_user_id`)
      .eq("id", p.disputeId)
      .maybeSingle();
    const row = d as { result_id: string; status: string; deleted_at: string | null; raised_by_user_id: string } | null;
    if (row && row.status === "open" && row.deleted_at == null) {
      const { data: rr } = await admin.from("accuracy_results").select("step_id, check_no").eq("id", row.result_id).maybeSingle();
      const ri = rr as { step_id: string; check_no: number } | null;
      if (ri && stepIds.includes(ri.step_id)) {
        const { data: upd } = await admin
          .from("accuracy_disputes")
          .update({
            status: "confirmed",
            resolved_by: viewer.fullName,
            resolved_by_user_id: viewer.userId,
            resolved_at: new Date().toISOString(),
            resolved_master_version: version,
          })
          .eq("id", p.disputeId)
          .eq("status", "open")
          .is("deleted_at", null)
          .select("id");
        if (((upd ?? []) as unknown[]).length > 0) {
          dispute = "confirmed";
          const text = notificationText("accepted", { name: viewer.fullName, check: ri.check_no });
          await sendNotifications(deps.notify, [
            { userId: row.raised_by_user_id, ...text, link: `/accuracy/compare?check=${ri.check_no}` },
          ]);
        }
      }
    }
  }
  const staleRemaining = await countStale(admin, stepIds, versionRow.id);
  return res(200, { version, regradedResult, staleRemaining, dispute });
}

/** POST /api/admin/accuracy/masters/save */
export async function handleMasterSave(deps: SaveDeps, body: Record<string, unknown>): Promise<HandlerResult> {
  const { admin, viewer } = deps;
  if (!viewer.isAdmin) return err(403, "Forbidden");
  const parsed = parseSave(body);
  if ("status" in parsed) return parsed;
  const p = parsed;

  // Step 2a: a repair completes the metadata of the version a failed save just wrote.
  if (p.repairVersion != null) {
    const { data: cur } = await admin.from("accuracy_item_masters").select("version").eq("item_id", p.itemId).maybeSingle();
    const currentVersion = (cur as { version: number } | null)?.version;
    const row = currentVersion != null ? await versionRowOf(admin, p.itemId, p.repairVersion) : null;
    if (
      currentVersion == null ||
      !canRepairVersion({
        currentVersion,
        repairVersion: p.repairVersion,
        versionRow: row ? { version: row.version, source: row.source, created_at: row.created_at } : null,
        now: deps.now ?? new Date(),
      })
    ) {
      return err(409, "repair_not_applicable");
    }
    const ok = await markEdit(admin, row!.id, viewer.userId, p);
    if (!ok) return err(500, "version_metadata_failed", { version: p.repairVersion });
    return finish(deps, p, row!, p.repairVersion);
  }

  // Step 3
  const { data: cur } = await admin
    .from("accuracy_item_masters")
    .select("version, file_name, master_json")
    .eq("item_id", p.itemId)
    .maybeSingle();
  const current = cur as { version: number; file_name: string; master_json: string } | null;
  if (!current) return err(404, "Master not found");
  if (current.version !== p.expectedVersion) return err(409, "master_changed", { currentVersion: current.version });
  if (!isAnchored(current.master_json)) return err(422, "instance_not_anchored");

  // Step 4
  const sportKey = await sportKeyOfItem(admin, p.itemId);
  const merged = applyMasterEdits(current.master_json, p.edits!, p.scopeCodes, sportKey);
  if (!merged.ok) return err(merged.status, merged.error, merged.message ? { message: merged.message } : {});

  // Step 4a: no change, write nothing.
  if (!merged.changed) {
    const stepIds = await stepIdsOfItem(admin, p.itemId);
    const vr = await currentVersionRow(admin, p.itemId);
    const staleRemaining = vr ? await countStale(admin, stepIds, vr.id) : 0;
    return res(200, { version: current.version, unchanged: true, regradedResult: null, staleRemaining, dispute: null });
  }

  // Step 5
  const { data: upd, error: upErr } = await admin
    .from("accuracy_item_masters")
    .update({
      master_json: merged.json,
      file_name: p.fileName ?? current.file_name,
      uploaded_by: viewer.userId,
      uploaded_at: new Date().toISOString(),
    })
    .eq("item_id", p.itemId)
    .eq("version", p.expectedVersion!)
    .select("version");
  if (upErr) {
    console.error("master update failed", upErr);
    return err(500, "Could not save the master");
  }
  const updRows = (upd ?? []) as { version: number }[];
  if (updRows.length === 0) return err(409, "master_changed");
  const version = updRows[0].version;

  // Step 6: fatal for the dispute auto-link, so a failure is reported with the new version.
  const row = await versionRowOf(admin, p.itemId, version);
  if (!row || !(await markEdit(admin, row.id, viewer.userId, p))) {
    console.error("version metadata update failed", p.itemId, version);
    return err(500, "version_metadata_failed", { version });
  }
  return finish(deps, p, row, version);
}

async function markEdit(admin: SupabaseClient, versionId: string, userId: string, p: ParsedSave): Promise<boolean> {
  const { error } = await admin
    .from("accuracy_master_versions")
    .update({ source: "edit", created_by: userId, reason: p.reason, source_dispute_id: p.disputeId })
    .eq("id", versionId);
  return !error;
}

/** POST /api/admin/accuracy/masters/regrade */
export async function handleMasterRegrade(
  deps: Pick<SaveDeps, "admin" | "viewer">,
  body: Record<string, unknown>
): Promise<HandlerResult> {
  const { admin, viewer } = deps;
  if (!viewer.isAdmin) return err(403, "Forbidden");
  if (body.result_id !== undefined) {
    if (!isUuid(body.result_id)) return err(400, "invalid_result_id");
    const { data } = await admin.from("accuracy_results").select("step_id").eq("id", body.result_id).maybeSingle();
    const step = data as { step_id: string } | null;
    if (!step) return err(404, "Attempt not found");
    const itemId = await itemIdOfStep(admin, step.step_id);
    const version = itemId ? await currentVersionRow(admin, itemId) : null;
    if (!version) return err(409, "data_unavailable");
    const out = await regradeResult(admin, body.result_id, version);
    return res(200, { updated: out.ok ? 1 : 0, failed: out.ok ? 0 : 1, remaining: 0, nextAfterId: null });
  }
  if (!isUuid(body.item_id)) return err(400, "invalid_item_id");
  if (body.after_id !== undefined && !isUuid(body.after_id)) return err(400, "invalid_after_id");
  let limit: number | undefined;
  if (body.limit !== undefined) {
    const n = parsePositiveInt(body.limit);
    if (n == null || n > MAX_BATCH_LIMIT) return err(400, "invalid_limit");
    limit = n;
  }
  const out = await regradeBatch(admin, body.item_id, { limit, afterId: (body.after_id as string | undefined) ?? null });
  return res(200, { ...out });
}
