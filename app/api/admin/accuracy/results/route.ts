import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/accuracy/structure";
import { whenLive } from "@/lib/accuracy/live-results";

async function verifyAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: roles } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id);
  const isAdmin =
    roles?.some((r) => r.role === "admin" || r.role === "super_admin") ?? false;
  return isAdmin ? user : null;
}

function forbidden() {
  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

const RESULT_COLUMNS =
  "id, check_no, step_id, user_id, graded_by, created_at, learner_file_name, tolerance, accuracy, master_total, analyst_total, exact, wrong_stat, wrong_player, wrong_team, missed, extra, avg_time_drift, category_breakdown, stats_compared";

// GET /api/admin/accuracy/results?step_id=...&user_id=...
// Attempts for a learner on a step, newest first. The learner JSON is never returned.
export async function GET(request: Request) {
  const user = await verifyAdmin();
  if (!user) return forbidden();
  const params = new URL(request.url).searchParams;
  const countFor = params.get("disputes_for");
  if (countFor !== null) {
    // GET ?disputes_for=<result id>: how many disputes a delete of that attempt would remove.
    if (!isUuid(countFor)) return bad("disputes_for must be a result id");
    const { count, error: countError } = await createAdminClient()
      .from("accuracy_disputes")
      .select("id", { count: "exact", head: true })
      .eq("result_id", countFor);
    if (countError) return bad(countError.message, 500);
    return NextResponse.json({ disputes: count ?? 0 });
  }
  const stepId = params.get("step_id");
  const userId = params.get("user_id");
  if (!isUuid(stepId) || !isUuid(userId)) {
    return bad("step_id and user_id are required");
  }
  const admin = createAdminClient();
  // Deleted checks are not attempts any more (see live-results.ts).
  const { data, error } = await whenLive((live) => {
    const q = admin.from("accuracy_results").select(RESULT_COLUMNS).eq("step_id", stepId).eq("user_id", userId);
    return (live ? q.is("deleted_at", null) : q).order("created_at", { ascending: false });
  });
  if (error) return bad(error.message, 500);
  return NextResponse.json({ results: data ?? [] });
}

// DELETE /api/admin/accuracy/results?id=...
// Removes one attempt (and its stored learner file). If it was the only
// attempt and there is no sign-off, the step is open again for the learner.
export async function DELETE(request: Request) {
  const user = await verifyAdmin();
  if (!user) return forbidden();
  const id = new URL(request.url).searchParams.get("id");
  if (!isUuid(id)) return bad("id is required");
  const admin = createAdminClient();
  // Disputes on the attempt are removed with it (foreign key cascade). Report how many.
  const { count } = await admin
    .from("accuracy_disputes")
    .select("id", { count: "exact", head: true })
    .eq("result_id", id);
  const { error } = await admin.from("accuracy_results").delete().eq("id", id);
  if (error) return bad(error.message, 500);
  return NextResponse.json({ success: true, disputesRemoved: count ?? 0 });
}
