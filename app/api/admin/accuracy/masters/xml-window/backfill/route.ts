import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/accuracy/auth";
import { readJson } from "@/lib/accuracy/http";
import { handleBackfillApply, handleBackfillPlan } from "@/lib/accuracy/master-window-backfill";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// One-off bulk backfill of the "Master from SportsCode XML" marker (admin or super_admin).
// GET   dry run: lists the unmarked masters and counts. Writes nothing.
// POST  { item_id }  marks that check's master (new master version) and regrades its attempts.
//       Writes the live database. Only the admin button on the Accuracy page should call it.
export async function GET() {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;
  const r = await handleBackfillPlan({ admin: createAdminClient(), viewer: auth.viewer });
  return NextResponse.json(r.body, { status: r.status });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;
  const body = await readJson(request, 10_000);
  if (!body) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  const r = await handleBackfillApply({ admin: createAdminClient(), viewer: auth.viewer }, body);
  return NextResponse.json(r.body, { status: r.status });
}
