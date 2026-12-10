import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/accuracy/auth";
import { bad, readJson } from "@/lib/accuracy/http";
import { handleMasterMerge } from "@/lib/accuracy/master-stat-merge-handler";
import { isUuid } from "@/lib/accuracy/structure";

export const dynamic = "force-dynamic";

// POST /api/admin/accuracy/masters/merge  (admin or super_admin)
//   { item_id, mode: "preview" | "save", old_json, selected?: string[], offset?: number, expected_version? }
// "preview" writes nothing. "save" writes the current master plus the chosen stat types of the old master
// as a new master version (the previous version is kept). Stored results are not regraded.
export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;
  const body = await readJson(request, 4_600_000);
  if (!body || !isUuid(body.item_id) || (body.mode !== "preview" && body.mode !== "save") || typeof body.old_json !== "string") {
    return bad("Invalid body");
  }
  const sel = body.selected;
  if (sel !== undefined && (!Array.isArray(sel) || sel.length > 500 || !sel.every((s) => typeof s === "string" && s.length <= 100))) {
    return bad("Invalid body");
  }
  if (body.offset !== undefined && (typeof body.offset !== "number" || !Number.isFinite(body.offset) || Math.abs(body.offset) > 3600)) {
    return bad("Invalid body");
  }
  if (body.expected_version !== undefined && !Number.isInteger(body.expected_version)) return bad("Invalid body");
  const r = await handleMasterMerge(
    { admin: createAdminClient(), userId: auth.viewer.userId, isAdmin: auth.viewer.isAdmin },
    {
      itemId: body.item_id,
      mode: body.mode,
      oldJson: body.old_json,
      selected: sel as string[] | undefined,
      offset: body.offset as number | undefined,
      expectedVersion: body.expected_version as number | undefined,
    }
  );
  return NextResponse.json(r.body, { status: r.status });
}
