import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/accuracy/auth";
import { loadPeople } from "@/lib/accuracy/people";

// GET /api/admin/accuracy/people  (admin or super_admin)
// [{ username, role }] for the role column of the Disputes Daily tab. Learners are "analyst".
export async function GET() {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;
  try {
    return NextResponse.json({ people: await loadPeople(createAdminClient()) });
  } catch (e) {
    console.error("load people failed", e);
    return NextResponse.json({ error: "Could not load people" }, { status: 500 });
  }
}
