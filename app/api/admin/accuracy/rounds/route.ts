import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { cleanInt, cleanName, isUuid } from "@/lib/accuracy/structure";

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
// GET /api/admin/accuracy/rounds - all rounds (labels only; stats come from the sport's template)
export async function GET() {
  const user = await verifyAdmin();
  if (!user) return forbidden();
  const admin = createAdminClient();
  const { data: rounds, error } = await admin
    .from("accuracy_rounds")
    .select("*")
    .order("position", { ascending: true });
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ rounds: rounds ?? [] });
}
// POST /api/admin/accuracy/rounds
//   { action: "create_round", name }
export async function POST(request: Request) {
  const user = await verifyAdmin();
  if (!user) return forbidden();

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const admin = createAdminClient();

  if (body.action === "create_round") {
    const name = cleanName(body.name);
    if (!name) {
      return NextResponse.json({ error: "name is required" }, { status: 400 });
    }
    const { data: last } = await admin
      .from("accuracy_rounds")
      .select("position")
      .order("position", { ascending: false })
      .limit(1);
    const { data, error } = await admin
      .from("accuracy_rounds")
      .insert({
        name,
        position: (last?.[0]?.position ?? -1) + 1,
      })
      .select()
      .single();
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ round: data });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}

// PUT /api/admin/accuracy/rounds
//   { type: "round", id, name?, position? }
export async function PUT(request: Request) {
  const user = await verifyAdmin();
  if (!user) return forbidden();

  const body = await request.json().catch(() => null);
  if (!isUuid(body?.id) || body.type !== "round") {
    return NextResponse.json(
      { error: "type (round) and id are required" },
      { status: 400 }
    );
  }

  const updates: Record<string, unknown> = {};
  if (body.name !== undefined) {
    const name = cleanName(body.name);
    if (!name) {
      return NextResponse.json({ error: "name cannot be empty" }, { status: 400 });
    }
    updates.name = name;
  }
  const position = cleanInt(body.position, 0);
  if (position !== undefined) updates.position = position;
  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("accuracy_rounds")
    .update(updates)
    .eq("id", body.id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ success: true });
}

// DELETE /api/admin/accuracy/rounds?type=round&id=...
// Refused (409) while items still use the round.
export async function DELETE(request: Request) {
  const user = await verifyAdmin();
  if (!user) return forbidden();

  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type");
  const id = searchParams.get("id");
  if (!isUuid(id) || type !== "round") {
    return NextResponse.json(
      { error: "type (round) and id are required" },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("accuracy_rounds")
    .delete()
    .eq("id", id);
  if (error) {
    // 23503 = foreign key violation: an item still uses this round.
    if (error.code === "23503") {
      return NextResponse.json(
        { error: "Remove or change the accuracy items that use this round first." },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ success: true });
}
