// Stored coding-tool user id per LMS learner (table accuracy_coder_ids, migration 012).
// Callers pass a service-role client. A missing table (012 not run yet) reads as "no ids".
import type { SupabaseClient } from "@supabase/supabase-js";
import { isToolUserId } from "./coding-tool/client";

export async function loadCoderIds(admin: SupabaseClient, userIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (userIds.length === 0) return out;
  const { data, error } = await admin
    .from("accuracy_coder_ids")
    .select("user_id, coding_tool_user_id")
    .in("user_id", userIds);
  if (error) return out;
  for (const r of (data ?? []) as { user_id: string; coding_tool_user_id: string }[]) {
    out.set(r.user_id, r.coding_tool_user_id);
  }
  return out;
}

export type SetCoderIdResult = { ok: true } | { ok: false; error: string; status: number };

/** Save (or clear, with null) the coding-tool user id of a learner. */
export async function setCoderId(
  admin: SupabaseClient,
  userId: string,
  codingUserId: string | null
): Promise<SetCoderIdResult> {
  if (codingUserId === null) {
    const { error } = await admin.from("accuracy_coder_ids").delete().eq("user_id", userId);
    return error ? { ok: false, error: error.message, status: 500 } : { ok: true };
  }
  if (!isToolUserId(codingUserId)) return { ok: false, error: "Invalid coding tool user id", status: 400 };
  const { data: existing, error: readError } = await admin
    .from("accuracy_coder_ids")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (readError) return { ok: false, error: readError.message, status: 500 };
  const now = new Date().toISOString();
  const { error } = existing
    ? await admin
        .from("accuracy_coder_ids")
        .update({ coding_tool_user_id: codingUserId, updated_at: now })
        .eq("user_id", userId)
    : await admin
        .from("accuracy_coder_ids")
        .insert({ user_id: userId, coding_tool_user_id: codingUserId, updated_at: now });
  if (error) {
    if ((error as { code?: string }).code === "23505" || /duplicate|unique/i.test(error.message)) {
      return { ok: false, error: "That coding tool ID is already used by another learner", status: 409 };
    }
    return { ok: false, error: error.message, status: 500 };
  }
  return { ok: true };
}