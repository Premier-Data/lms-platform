// Route logic for masters/xml-window: read or set the "master from SportsCode XML (10s window)"
// marker on the current master of a check. Setting it rewrites the stored master text, so the
// database triggers (migration 009) make a new master version. Stored results are not regraded here.
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasXmlWindowMarker } from "./compare/grade";
import { withXmlWindow } from "./master-window";
import { saveMaster } from "./save-master";

export type WindowResult =
  | { status: 200; body: { xmlWindow: boolean; changed: boolean; hasMaster: true } }
  | { status: 200; body: { hasMaster: false; xmlWindow: false; changed: false } }
  | { status: 400 | 404 | 500; body: { error: string } };

type MasterRow = { file_name: string; master_json: string };

async function currentMaster(admin: SupabaseClient, itemId: string): Promise<MasterRow | null> {
  const { data } = await admin
    .from("accuracy_item_masters")
    .select("file_name, master_json")
    .eq("item_id", itemId)
    .maybeSingle();
  return (data as MasterRow | null) ?? null;
}

export async function getXmlWindow(admin: SupabaseClient, itemId: string): Promise<WindowResult> {
  const m = await currentMaster(admin, itemId);
  if (!m) return { status: 200, body: { hasMaster: false, xmlWindow: false, changed: false } };
  return { status: 200, body: { hasMaster: true, xmlWindow: hasXmlWindowMarker(m.master_json), changed: false } };
}

export async function setXmlWindow(
  admin: SupabaseClient,
  input: { itemId: string; userId: string; enabled: boolean }
): Promise<WindowResult> {
  const m = await currentMaster(admin, input.itemId);
  if (!m) return { status: 404, body: { error: "This check has no master yet" } };
  const next = withXmlWindow(m.master_json, input.enabled);
  if (hasXmlWindowMarker(next) !== input.enabled) return { status: 400, body: { error: "The master is not a JSON report" } };
  if (next === m.master_json) return { status: 200, body: { hasMaster: true, xmlWindow: input.enabled, changed: false } };
  const saved = await saveMaster(admin, { itemId: input.itemId, fileName: m.file_name, json: next, userId: input.userId });
  if (!saved.ok) return { status: 500, body: { error: saved.error } };
  return { status: 200, body: { hasMaster: true, xmlWindow: input.enabled, changed: true } };
}
