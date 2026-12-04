import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { cleanInt, cleanName, isUuid } from "@/lib/accuracy/structure";
import { cleanStatCodes, cleanTemplateInput } from "@/lib/accuracy/templates";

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
async function catalogCodes(admin: ReturnType<typeof createAdminClient>, sportId: string) {
  const { data } = await admin.from("accuracy_sport_stats").select("code").eq("sport_id", sportId);
  return (data ?? []).map((r) => r.code as string);
}

// POST /api/admin/accuracy/templates  { sport_id, name, stat_codes? }
// A category template belongs to one sport and is shared by every round.
export async function POST(request: Request) {
  const user = await verifyAdmin();
  if (!user) return forbidden();
  const body = await request.json().catch(() => null);
  if (!body || !isUuid(body.sport_id)) return bad("sport_id is required");
  const admin = createAdminClient();
  const { data: sport } = await admin
    .from("accuracy_sports")
    .select("id")
    .eq("id", body.sport_id)
    .maybeSingle();
  if (!sport) return bad("Sport not found", 404);
  const checked = cleanTemplateInput(body, await catalogCodes(admin, body.sport_id));
  if (!checked.ok) return bad(checked.error);
  const { data: last } = await admin
    .from("accuracy_stat_categories")
    .select("position")
    .eq("sport_id", body.sport_id)
    .order("position", { ascending: false })
    .limit(1);
  const { data, error } = await admin
    .from("accuracy_stat_categories")
    .insert({
      sport_id: body.sport_id,
      name: checked.value.name,
      stat_codes: checked.value.stat_codes,
      position: (last?.[0]?.position ?? -1) + 1,
    })
    .select("id, sport_id, name, stat_codes, position")
    .single();
  if (error) {
    if (error.code === "23505") return bad("This sport already has a template with that name", 409);
    return bad(error.message, 500);
  }
  return NextResponse.json({ template: data });
}

// PUT /api/admin/accuracy/templates  { id, name?, stat_codes?, position? }
// Changes apply to results graded from now on. Stored results keep their stats.
// The template's sport never changes.
export async function PUT(request: Request) {
  const user = await verifyAdmin();
  if (!user) return forbidden();
  const body = await request.json().catch(() => null);
  if (!body || !isUuid(body.id)) return bad("id is required");
  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("accuracy_stat_categories")
    .select("id, sport_id")
    .eq("id", body.id)
    .maybeSingle();
  if (!existing) return bad("Template not found", 404);
  const updates: Record<string, unknown> = {};
  if (body.name !== undefined) {
    const name = cleanName(body.name);
    if (!name) return bad("name cannot be empty");
    updates.name = name;
  }
  if (body.stat_codes !== undefined) {
    const codes = cleanStatCodes(body.stat_codes, await catalogCodes(admin, existing.sport_id as string));
    if (!codes.ok) return bad(codes.error);
    updates.stat_codes = codes.codes;
  }
  const position = cleanInt(body.position, 0);
  if (position !== undefined) updates.position = position;
  if (Object.keys(updates).length === 0) return bad("Nothing to update");
  const { error } = await admin.from("accuracy_stat_categories").update(updates).eq("id", body.id);
  if (error) {
    if (error.code === "23505") return bad("This sport already has a template with that name", 409);
    return bad(error.message, 500);
  }
  return NextResponse.json({ success: true });
}

// DELETE /api/admin/accuracy/templates?id=...
// Refused (409) while items still use the template.
export async function DELETE(request: Request) {
  const user = await verifyAdmin();
  if (!user) return forbidden();
  const id = new URL(request.url).searchParams.get("id");
  if (!isUuid(id)) return bad("id is required");
  const admin = createAdminClient();
  const { error } = await admin.from("accuracy_stat_categories").delete().eq("id", id);
  if (error) {
    // 23503 = foreign key violation: an item still uses this template.
    if (error.code === "23503") {
      return bad("Remove or change the accuracy items that use this template first.", 409);
    }
    return bad(error.message, 500);
  }
  return NextResponse.json({ success: true });
}