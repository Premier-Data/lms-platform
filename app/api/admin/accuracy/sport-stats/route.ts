import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/accuracy/structure";

export const dynamic = "force-dynamic";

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
// GET /api/admin/accuracy/sport-stats?sport_id=...  the sport's stat list
export async function GET(request: Request) {
  const user = await verifyAdmin();
  if (!user) return forbidden();
  const sportId = new URL(request.url).searchParams.get("sport_id");
  if (!isUuid(sportId)) return bad("sport_id is required");
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("accuracy_sport_stats")
    .select("code, name, group_name")
    .eq("sport_id", sportId);
  if (error) return bad(error.message, 500);
  // Seeded order is not stored, so order by group then name for a stable list.
  const stats = (data ?? [])
    .map((r) => ({ code: r.code as string, name: r.name as string, group: (r.group_name as string | null) ?? "Other" }))
    .sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
  return NextResponse.json({ stats });
}