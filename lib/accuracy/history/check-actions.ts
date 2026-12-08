// Delete, restore and category edits for the history page. Admin only: every function returns 403
// for a non-admin before any query. Delete is soft: only deleted_at and deleted_by are written.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Viewer } from "../auth";
import type { HandlerResult } from "../masters-handlers";
import { parsePositiveInt } from "../http";
import { HISTORY_CATEGORIES } from "./load-history";
type Deps = { admin: SupabaseClient; viewer: Viewer; now?: Date };
const res = (status: number, body: Record<string, unknown>): HandlerResult => ({ status, body });
const FORBIDDEN = () => res(403, { error: "Forbidden" });
type Found = { ok: true; deletedAt: string | null } | { ok: false; result: HandlerResult };
async function find(admin: SupabaseClient, checkNo: number): Promise<Found> {
  const { data, error } = await admin.from("accuracy_results").select("check_no, deleted_at").eq("check_no", checkNo).maybeSingle();
  if (error) {
    console.error("history action lookup failed", error);
    return { ok: false, result: res(500, { error: "Could not read the check" }) };
  }
  if (!data) return { ok: false, result: res(404, { error: "Check not found" }) };
  return { ok: true, deletedAt: (data as { deleted_at: string | null }).deleted_at ?? null };
}
async function write(admin: SupabaseClient, checkNo: number, values: Record<string, unknown>): Promise<HandlerResult | null> {
  const { error } = await admin.from("accuracy_results").update(values).eq("check_no", checkNo);
  if (error) {
    console.error("history action failed", error);
    return res(500, { error: "Could not save the change" });
  }
  return null;
}
export async function deleteCheck({ admin, viewer, now }: Deps, checkNo: number): Promise<HandlerResult> {
  if (!viewer.isAdmin) return FORBIDDEN();
  const f = await find(admin, checkNo);
  if (!f.ok) return f.result;
  if (f.deletedAt) return res(200, { ok: true, changed: false });
  const failed = await write(admin, checkNo, { deleted_at: (now ?? new Date()).toISOString(), deleted_by: viewer.fullName });
  return failed ?? res(200, { ok: true, changed: true });
}
export async function restoreCheck({ admin, viewer }: Deps, checkNo: number): Promise<HandlerResult> {
  if (!viewer.isAdmin) return FORBIDDEN();
  const f = await find(admin, checkNo);
  if (!f.ok) return f.result;
  if (!f.deletedAt) return res(200, { ok: true, changed: false });
  const failed = await write(admin, checkNo, { deleted_at: null, deleted_by: null });
  return failed ?? res(200, { ok: true, changed: true });
}
export async function setCheckCategory({ admin, viewer }: Deps, checkNo: number, category: unknown): Promise<HandlerResult> {
  if (!viewer.isAdmin) return FORBIDDEN();
  if (category !== null && !(HISTORY_CATEGORIES as readonly unknown[]).includes(category)) return res(400, { error: "invalid_category" });
  const f = await find(admin, checkNo);
  if (!f.ok) return f.result;
  const failed = await write(admin, checkNo, { category });
  return failed ?? res(200, { ok: true });
}
/** Body: { action: "delete" | "restore" | "set_category", check_no, category? }. */
export async function handleHistoryAction(deps: Deps, body: Record<string, unknown> | null): Promise<HandlerResult> {
  if (!deps.viewer.isAdmin) return FORBIDDEN();
  if (!body) return res(400, { error: "Invalid body" });
  const checkNo = parsePositiveInt(body.check_no);
  if (checkNo == null) return res(400, { error: "invalid_check_no" });
  switch (body.action) {
    case "delete":
      return deleteCheck(deps, checkNo);
    case "restore":
      return restoreCheck(deps, checkNo);
    case "set_category":
      return setCheckCategory(deps, checkNo, body.category === undefined ? "invalid" : body.category);
    default:
      return res(400, { error: "invalid_action" });
  }
}
