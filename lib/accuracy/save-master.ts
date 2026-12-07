// The one place a master JSON is written to accuracy_item_masters. Upload and the coding
// tool fetch both use it; the database triggers (migration 009) bump the version.
import type { SupabaseClient } from "@supabase/supabase-js";

export async function saveMaster(
  admin: SupabaseClient,
  input: { itemId: string; fileName: string; json: string; userId: string }
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await admin.from("accuracy_item_masters").upsert({
    item_id: input.itemId,
    file_name: input.fileName,
    master_json: input.json,
    uploaded_by: input.userId,
    uploaded_at: new Date().toISOString(),
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}