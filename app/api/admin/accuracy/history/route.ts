import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/accuracy/auth";
import { readJson } from "@/lib/accuracy/http";
import { handleHistoryAction } from "@/lib/accuracy/history/check-actions";
export const dynamic = "force-dynamic";
// POST /api/admin/accuracy/history  { action: "delete" | "restore" | "set_category", check_no, category? }
// Admin or super_admin. Delete is soft (deleted_at / deleted_by); restore clears them.
export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;
  const r = await handleHistoryAction(
    { admin: createAdminClient(), viewer: auth.viewer },
    await readJson(request, 10_000)
  );
  return NextResponse.json(r.body, { status: r.status });
}
