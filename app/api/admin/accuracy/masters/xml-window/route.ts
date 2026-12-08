import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/accuracy/auth";
import { bad, readJson } from "@/lib/accuracy/http";
import { isUuid } from "@/lib/accuracy/structure";
import { getXmlWindow, setXmlWindow } from "@/lib/accuracy/master-window-handler";

export const dynamic = "force-dynamic";

// GET  /api/admin/accuracy/masters/xml-window?item_id=...   { hasMaster, xmlWindow }
// POST /api/admin/accuracy/masters/xml-window  { item_id, enabled }  set or clear the marker
//   "master from SportsCode XML (10s window)" on the check's current master (new master version).
// Admin or super_admin. Stored results are not regraded; use the master regrade for that.
export async function GET(request: Request) {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;
  const itemId = new URL(request.url).searchParams.get("item_id");
  if (!isUuid(itemId)) return bad("item_id is required");
  const r = await getXmlWindow(createAdminClient(), itemId);
  return NextResponse.json(r.body, { status: r.status });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;
  const body = await readJson(request, 10_000);
  if (!body || !isUuid(body.item_id) || typeof body.enabled !== "boolean") return bad("Invalid body");
  const r = await setXmlWindow(createAdminClient(), {
    itemId: body.item_id,
    userId: auth.viewer.userId,
    enabled: body.enabled,
  });
  return NextResponse.json(r.body, { status: r.status });
}
