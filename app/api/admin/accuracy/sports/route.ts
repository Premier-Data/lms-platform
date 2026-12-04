import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { cleanInt, cleanName, isUuid } from "@/lib/accuracy/structure";
import { sportKeyFromName } from "@/lib/accuracy/sports";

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
// GET /api/admin/accuracy/sports - sports with their category templates
export async function GET() {
  const user = await verifyAdmin();
  if (!user) return forbidden();
  const admin = createAdminClient();
  const { data: sports, error } = await admin
    .from("accuracy_sports")
    .select("id, key, name, position")
    .order("position", { ascending: true });
  if (error) return bad(error.message, 500);
  const { data: templates } = await admin
    .from("accuracy_stat_categories")
    .select("id, sport_id, name, stat_codes, position")
    .order("position", { ascending: true })
    .order("name", { ascending: true });
  const { data: stats } = await admin.from("accuracy_sport_stats").select("sport_id");
  const counts = new Map<string, number>();
  for (const s of stats ?? []) counts.set(s.sport_id as string, (counts.get(s.sport_id as string) ?? 0) + 1);
  return NextResponse.json({
    sports: (sports ?? []).map((sp) => ({
      ...sp,
      statCount: counts.get(sp.id as string) ?? 0,
      templates: (templates ?? []).filter((t) => t.sport_id === sp.id),
    })),
  });
}

// POST /api/admin/accuracy/sports  { name }  add a sport (its stat list fills from a master JSON)
export async function POST(request: Request) {
  const user = await verifyAdmin();
  if (!user) return forbidden();
  const body = await request.json().catch(() => null);
  const name = cleanName(body?.name);
  const key = name ? sportKeyFromName(name) : null;
  if (!name || !key) return bad("name is required");
  const admin = createAdminClient();
  const { data: last } = await admin
    .from("accuracy_sports")
    .select("position")
    .order("position", { ascending: false })
    .limit(1);
  const { data, error } = await admin
    .from("accuracy_sports")
    .insert({ key, name, position: (last?.[0]?.position ?? -1) + 1 })
    .select("id, key, name, position")
    .single();
  if (error) {
    if (error.code === "23505") return bad("That sport already exists", 409);
    return bad(error.message, 500);
  }
  return NextResponse.json({ sport: data });
}

// PUT /api/admin/accuracy/sports  { id, name?, position? }
export async function PUT(request: Request) {
  const user = await verifyAdmin();
  if (!user) return forbidden();
  const body = await request.json().catch(() => null);
  if (!isUuid(body?.id)) return bad("id is required");
  const updates: Record<string, unknown> = {};
  if (body.name !== undefined) {
    const name = cleanName(body.name);
    if (!name) return bad("name cannot be empty");
    updates.name = name;
  }
  const position = cleanInt(body.position, 0);
  if (position !== undefined) updates.position = position;
  if (Object.keys(updates).length === 0) return bad("Nothing to update");
  const admin = createAdminClient();
  const { error } = await admin.from("accuracy_sports").update(updates).eq("id", body.id);
  if (error) return bad(error.message, 500);
  return NextResponse.json({ success: true });
}