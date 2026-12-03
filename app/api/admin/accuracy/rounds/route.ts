import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { cleanInt, cleanName, cleanStats, isUuid } from "@/lib/accuracy/structure";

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
// GET /api/admin/accuracy/rounds - all rounds with their categories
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
  const ids = (rounds ?? []).map((r) => r.id);
  const { data: categories } = ids.length
    ? await admin
        .from("accuracy_stat_categories")
        .select("*")
        .in("round_id", ids)
        .order("position", { ascending: true })
    : { data: [] };

  return NextResponse.json({
    rounds: (rounds ?? []).map((r) => ({
      ...r,
      categories: (categories ?? []).filter((c) => c.round_id === r.id),
    })),
  });
}

// POST /api/admin/accuracy/rounds
//   { action: "create_round", name }
//   { action: "create_category", round_id, name, stats? }
//   { action: "copy_round", round_id, name? }  copies the categories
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

  if (body.action === "create_category") {
    const name = cleanName(body.name);
    if (!isUuid(body.round_id) || !name) {
      return NextResponse.json(
        { error: "round_id and name are required" },
        { status: 400 }
      );
    }
    const { data: last } = await admin
      .from("accuracy_stat_categories")
      .select("position")
      .eq("round_id", body.round_id)
      .order("position", { ascending: false })
      .limit(1);
    const { data, error } = await admin
      .from("accuracy_stat_categories")
      .insert({
        round_id: body.round_id,
        name,
        stats: cleanStats(body.stats),
        position: (last?.[0]?.position ?? -1) + 1,
      })
      .select()
      .single();
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ category: data });
  }

  if (body.action === "copy_round") {
    if (!isUuid(body.round_id)) {
      return NextResponse.json(
        { error: "round_id is required" },
        { status: 400 }
      );
    }
    const { data: source } = await admin
      .from("accuracy_rounds")
      .select("*")
      .eq("id", body.round_id)
      .maybeSingle();
    if (!source) {
      return NextResponse.json({ error: "Round not found" }, { status: 404 });
    }
    const { data: last } = await admin
      .from("accuracy_rounds")
      .select("position")
      .order("position", { ascending: false })
      .limit(1);
    const name = cleanName(body.name) ?? `${source.name} (copy)`;
    const { data: round, error } = await admin
      .from("accuracy_rounds")
      .insert({
        name,
        position: (last?.[0]?.position ?? -1) + 1,
      })
      .select()
      .single();
    if (error || !round) {
      return NextResponse.json(
        { error: error?.message ?? "Could not copy round" },
        { status: 500 }
      );
    }
    const { data: cats } = await admin
      .from("accuracy_stat_categories")
      .select("name, stats, position")
      .eq("round_id", source.id)
      .order("position", { ascending: true });
    if (cats && cats.length > 0) {
      const { error: catError } = await admin
        .from("accuracy_stat_categories")
        .insert(cats.map((c) => ({ ...c, round_id: round.id })));
      if (catError) {
        await admin.from("accuracy_rounds").delete().eq("id", round.id);
        return NextResponse.json({ error: catError.message }, { status: 500 });
      }
    }
    return NextResponse.json({ round });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}

// PUT /api/admin/accuracy/rounds
//   { type: "round", id, name?, position? }
//   { type: "category", id, name?, stats?, position? }
export async function PUT(request: Request) {
  const user = await verifyAdmin();
  if (!user) return forbidden();

  const body = await request.json().catch(() => null);
  if (!isUuid(body?.id) || (body.type !== "round" && body.type !== "category")) {
    return NextResponse.json(
      { error: "type (round|category) and id are required" },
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
  if (body.type === "category" && body.stats !== undefined) {
    updates.stats = cleanStats(body.stats);
  }
  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from(body.type === "round" ? "accuracy_rounds" : "accuracy_stat_categories")
    .update(updates)
    .eq("id", body.id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ success: true });
}

// DELETE /api/admin/accuracy/rounds?type=round|category&id=...
// Refused (409) while items still use the round or category.
export async function DELETE(request: Request) {
  const user = await verifyAdmin();
  if (!user) return forbidden();

  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type");
  const id = searchParams.get("id");
  if (!isUuid(id) || (type !== "round" && type !== "category")) {
    return NextResponse.json(
      { error: "type (round|category) and id are required" },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from(type === "round" ? "accuracy_rounds" : "accuracy_stat_categories")
    .delete()
    .eq("id", id);
  if (error) {
    // 23503 = foreign key violation: an item still uses this round/category.
    if (error.code === "23503") {
      return NextResponse.json(
        { error: `Remove or change the accuracy items that use this ${type} first.` },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ success: true });
}
