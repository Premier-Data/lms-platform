import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/accuracy/auth";
import { setCoderId } from "@/lib/accuracy/coder-ids";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/accuracy/structure";

export const dynamic = "force-dynamic";

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

// PUT /api/admin/accuracy/coder-ids  { user_id, coding_tool_user_id: string | null }
// Stores (or clears, with null or "") the coding tool user id of a learner.
export async function PUT(request: Request) {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return bad("Invalid body");
  const { user_id: userId, coding_tool_user_id: raw } = body as Record<string, unknown>;
  if (!isUuid(userId)) return bad("user_id is required");
  if (raw != null && typeof raw !== "string") return bad("coding_tool_user_id must be a string or null");
  const value = typeof raw === "string" && raw.trim() ? raw.trim() : null;
  const result = await setCoderId(createAdminClient(), userId, value);
  if (!result.ok) return bad(result.error, result.status);
  return NextResponse.json({ success: true, coding_tool_user_id: value });
}