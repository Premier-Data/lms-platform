// Route logic for POST masters/import: master JSON assigned by hand to chosen checks.
// Each row is checked and saved on its own, so one bad row never stops the others.
import type { SupabaseClient } from "@supabase/supabase-js";
import { MAX_UPLOAD_BYTES, parseMasterJson } from "./master-json";
import { planRow, type RowInput, type RowOutcome } from "./master-import";
import { saveMaster } from "./save-master";
export async function handleMasterImport(
  deps: { admin: SupabaseClient; userId: string },
  input: { mode: "check" | "save"; rows: RowInput[] }
): Promise<{ rows: RowOutcome[] }> {
  const { admin, userId } = deps;
  const ids = [...new Set(input.rows.map((r) => r.itemId))];
  const [items, masters] = await Promise.all([
    admin.from("accuracy_items").select("id").in("id", ids),
    admin.from("accuracy_item_masters").select("item_id, file_name").in("item_id", ids),
  ]);
  const lookupError = items.error?.message ?? masters.error?.message;
  if (lookupError) {
    return {
      rows: input.rows.map((r) => ({
        itemId: r.itemId,
        fileName: r.fileName,
        status: "failed",
        reason: `Could not look up checks: ${lookupError}`,
      })),
    };
  }
  const known = new Set(((items.data ?? []) as { id: string }[]).map((i) => i.id));
  const fileOf = new Map(((masters.data ?? []) as { item_id: string; file_name: string }[]).map((m) => [m.item_id, m.file_name]));
  const rows: RowOutcome[] = [];
  for (const r of input.rows) {
    const base = { itemId: r.itemId, fileName: r.fileName };
    if (!known.has(r.itemId)) {
      rows.push({ ...base, status: "invalid", reason: "Check not found" });
      continue;
    }
    if (Buffer.byteLength(r.text, "utf8") > MAX_UPLOAD_BYTES) {
      rows.push({ ...base, status: "invalid", reason: "File is larger than 4 MB" });
      continue;
    }
    const parsed = parseMasterJson(r.text, undefined, { xmlWindow: r.xmlWindow });
    if (!parsed.ok) {
      rows.push({ ...base, status: "invalid", reason: parsed.error });
      continue;
    }
    const currentFile = fileOf.get(r.itemId) ?? null;
    const plan = planRow({ currentFile, confirmReplace: r.confirmReplace === true });
    const head = { ...base, eventCount: parsed.eventCount, currentFile };
    if (input.mode === "check" || !plan.write) {
      rows.push({ ...head, status: plan.status });
      continue;
    }
    const saved = await saveMaster(admin, {
      itemId: r.itemId,
      fileName: r.fileName || "master.json",
      json: parsed.json,
      userId,
    });
    rows.push(saved.ok ? { ...head, status: "saved" } : { ...head, status: "failed", reason: saved.error });
  }
  return { rows };
}
