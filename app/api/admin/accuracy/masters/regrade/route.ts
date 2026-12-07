import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/accuracy/auth";
import { readJson } from "@/lib/accuracy/http";
import { handleMasterRegrade } from "@/lib/accuracy/masters-handlers";

// POST /api/admin/accuracy/masters/regrade  (admin or super_admin)
//   { item_id, after_id?, limit? }  one bounded batch of stale attempts of the item
//   { result_id }                   one attempt against the current master
export const maxDuration = 60;

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;
  const body = await readJson(request, 10_000);
  if (!body) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  const r = await handleMasterRegrade({ admin: createAdminClient(), viewer: auth.viewer }, body);
  return NextResponse.json(r.body, { status: r.status });
}
