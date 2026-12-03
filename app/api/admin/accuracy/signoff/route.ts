import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/accuracy/structure";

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

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

// POST /api/admin/accuracy/signoff  { step_id, user_id, action: "signoff" | "clear", note? }
// signoff completes the step for the learner without a graded result.
// clear removes the sign-off (see isSignedOff: sign-off counts only when it is
// later than the last clear). Graded results are not touched.
export async function POST(request: Request) {
  const user = await verifyAdmin();
  if (!user) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json().catch(() => null);
  if (!body || !isUuid(body.step_id) || !isUuid(body.user_id)) {
    return bad("step_id and user_id are required");
  }
  if (body.action !== "signoff" && body.action !== "clear") {
    return bad("action must be signoff or clear");
  }

  const admin = createAdminClient();
  const { data: step } = await admin
    .from("path_accuracy_steps")
    .select("id")
    .eq("id", body.step_id)
    .maybeSingle();
  if (!step) return bad("Step not found", 404);

  const now = new Date().toISOString();
  const fields =
    body.action === "signoff"
      ? {
          signed_off_by: user.id,
          signed_off_at: now,
          note:
            typeof body.note === "string" && body.note.trim()
              ? body.note.trim().slice(0, 500)
              : null,
        }
      : { cleared_at: now };

  const { error } = await admin
    .from("path_step_progress")
    .upsert(
      { step_id: body.step_id, user_id: body.user_id, ...fields },
      { onConflict: "step_id,user_id" }
    );
  if (error) return bad(error.message, 500);
  return NextResponse.json({ success: true });
}
