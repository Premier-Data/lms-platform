import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getViewer, unauthorized } from "@/lib/accuracy/auth";
import { handleDisputePost } from "@/lib/accuracy/disputes/handlers";
import { loadDisputes, loadDisputesForCheck } from "@/lib/accuracy/disputes/load-disputes";
import { defaultNotifier } from "@/lib/accuracy/disputes/notify";
import { parsePositiveInt, readJson } from "@/lib/accuracy/http";

// GET /api/accuracy/disputes
//   ?check_no=n   the disputes of one attempt (no archive cutoff)
//   otherwise     the list: own disputes for a learner, all for an admin. Rows raised more than
//                 14 Sydney days ago are cut in SQL, except for an admin who passes archived=1.
export async function GET(request: Request) {
  const viewer = await getViewer();
  if (!viewer) return unauthorized();
  const params = new URL(request.url).searchParams;
  const session = await createClient();

  if (params.has("check_no")) {
    const checkNo = parsePositiveInt(params.get("check_no"));
    if (checkNo == null) return NextResponse.json({ error: "invalid_check_no" }, { status: 400 });
    const r = await loadDisputesForCheck({ session, checkNo, isAdmin: viewer.isAdmin });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 500 });
    return NextResponse.json({ disputes: r.disputes }, { headers: { "Cache-Control": "no-store" } });
  }

  const page = params.has("page") ? parsePositiveInt(params.get("page")) : 1;
  const pageSize = params.has("pageSize") ? parsePositiveInt(params.get("pageSize")) : 1000;
  if (page == null || pageSize == null) return NextResponse.json({ error: "invalid_paging" }, { status: 400 });
  const r = await loadDisputes({
    session,
    admin: createAdminClient(),
    viewer,
    archived: params.get("archived") === "1",
    page,
    pageSize,
  });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 500 });
  return NextResponse.json(r.body, { headers: { "Cache-Control": "no-store" } });
}

// POST /api/accuracy/disputes  { check_no, instance_id, side, reason?, category? }
export async function POST(request: Request) {
  const viewer = await getViewer();
  if (!viewer) return unauthorized();
  const body = await readJson(request, 20_000);
  if (!body) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  const r = await handleDisputePost(
    { session: await createClient(), admin: createAdminClient(), viewer, notify: defaultNotifier },
    body
  );
  return NextResponse.json(r.body, { status: r.status });
}
