import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { forbidden, getViewer, unauthorized } from "@/lib/accuracy/auth";
import { parsePositiveInt } from "@/lib/accuracy/http";
import { HISTORY_MAX_LIMIT, loadHistory } from "@/lib/accuracy/history/load-history";
import { isUuid } from "@/lib/accuracy/structure";

// GET /api/accuracy/history?learner=<uuid>&limit=<=500>&offset=<n>&deleted=1
// A learner gets their own attempts (RLS). An admin gets all attempts and may filter by learner.
// Deleted checks are left out; deleted=1 lists them and is admin only (403 for learners).
export async function GET(request: Request) {
  const viewer = await getViewer();
  if (!viewer) return unauthorized();
  const params = new URL(request.url).searchParams;
  const learner = params.get("learner");
  if (learner && !isUuid(learner)) return NextResponse.json({ error: "invalid_learner" }, { status: 400 });
  const limit = params.has("limit") ? parsePositiveInt(params.get("limit")) : HISTORY_MAX_LIMIT;
  if (limit == null || limit > HISTORY_MAX_LIMIT) return NextResponse.json({ error: "invalid_limit" }, { status: 400 });
  const offset = params.has("offset") ? Number(params.get("offset")) : 0;
  if (!Number.isSafeInteger(offset) || offset < 0) return NextResponse.json({ error: "invalid_offset" }, { status: 400 });
  const deleted = params.get("deleted") === "1";
  if (deleted && !viewer.isAdmin) return forbidden();
  const r = await loadHistory({
    session: await createClient(),
    admin: createAdminClient(),
    viewer,
    learnerId: learner,
    limit,
    offset,
    deleted,
  });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 500 });
  return NextResponse.json(r.body, { headers: { "Cache-Control": "no-store" } });
}

