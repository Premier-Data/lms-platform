import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { MAX_UPLOAD_BYTES, parseMasterJson } from "@/lib/accuracy/master-json";
import { cleanItemInput } from "@/lib/accuracy/items";
import { isUuid } from "@/lib/accuracy/structure";
import { loadItems } from "@/lib/accuracy/admin-data";
import { saveMaster } from "@/lib/accuracy/save-master";
import {
  isMissingFixtureColumn,
  loadExistingLink,
  MIGRATION_014_NOTE,
  prepareFixtureFields,
} from "@/lib/accuracy/fixture-link";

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

// GET /api/admin/accuracy/items          the library (master JSON is never returned)
// GET /api/admin/accuracy/items?id=...   one item plus the paths that use it
export async function GET(request: Request) {
  const user = await verifyAdmin();
  if (!user) return forbidden();
  const admin = createAdminClient();
  const id = new URL(request.url).searchParams.get("id");
  const items = await loadItems(admin);
  if (id === null) return NextResponse.json({ items });
  if (!isUuid(id)) return bad("id is invalid");
  const item = items.find((i) => i.id === id);
  if (!item) return bad("Item not found", 404);
  return NextResponse.json({ item, paths: await pathsUsing(admin, id) });
}

async function pathsUsing(admin: ReturnType<typeof createAdminClient>, itemId: string) {
  const { data: steps } = await admin
    .from("path_accuracy_steps")
    .select("path_id")
    .eq("item_id", itemId);
  const pathIds = [...new Set((steps ?? []).map((s) => s.path_id as string))];
  if (pathIds.length === 0) return [] as { id: string; title: string }[];
  const { data: paths } = await admin
    .from("learning_paths")
    .select("id, title")
    .in("id", pathIds);
  return (paths ?? []) as { id: string; title: string }[];
}

// The chosen category template, so the item rules can check it belongs to the item's sport.
async function categoryInfo(
  admin: ReturnType<typeof createAdminClient>,
  categoryId: unknown
): Promise<{ sport_id: string } | null> {
  if (!isUuid(categoryId)) return null;
  const { data } = await admin
    .from("accuracy_stat_categories")
    .select("sport_id")
    .eq("id", categoryId)
    .maybeSingle();
  return data?.sport_id ? { sport_id: data.sport_id as string } : null;
}

// POST /api/admin/accuracy/items
//   JSON: { kind, sport_id, title, round_id?, category_id?, video_url?, fixture_uid? }  create an item
//   fixture_uid is checked against the Coder API and the match slug is derived from it (match_slug input is ignored)
//   multipart: item_id + file (master JSON, max 4 MB) + optional xml_window ("true"/"false")  upload or replace the master
export async function POST(request: Request) {
  const user = await verifyAdmin();
  if (!user) return forbidden();
  const admin = createAdminClient();
  if ((request.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const form = await request.formData().catch(() => null);
    const itemId = form?.get("item_id");
    const file = form?.get("file");
    if (!isUuid(itemId)) return bad("item_id is required");
    if (!(file instanceof File)) return bad("file is required");
    if (file.size > MAX_UPLOAD_BYTES) return bad("File is larger than 4 MB", 413);
    const { data: item } = await admin
      .from("accuracy_items")
      .select("id, sport_id")
      .eq("id", itemId)
      .maybeSingle();
    if (!item) return bad("Item not found", 404);
    const { data: sport } = await admin
      .from("accuracy_sports")
      .select("key")
      .eq("id", item.sport_id)
      .maybeSingle();
    // Optional "master from SportsCode XML (per-stat windows)" marker. Absent keeps the file as uploaded.
    const xmlField = form?.get("xml_window");
    const parsed = parseMasterJson(await file.text(), (sport?.key as string | undefined) ?? null, {
      xmlWindow: xmlField === "true" ? true : xmlField === "false" ? false : undefined,
    });
    if (!parsed.ok) return bad(parsed.error);
    const saved = await saveMaster(admin, {
      itemId,
      fileName: file.name || "master.json",
      json: parsed.json,
      userId: user.id,
    });
    if (!saved.ok) return bad(saved.error, 500);
    return NextResponse.json({ success: true, file_name: file.name, stats: parsed.stats });
  }
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return bad("Invalid body");
  const checked = cleanItemInput(body, await categoryInfo(admin, body.category_id));
  if (!checked.ok) return bad(checked.error);
  const prepared = await prepareFixtureFields(checked.fields, null);
  if (!prepared.ok) return bad(prepared.error, prepared.status);
  let warning = prepared.warning;
  let result = await admin
    .from("accuracy_items")
    .insert({ ...prepared.fields, created_by: user.id })
    .select()
    .single();
  if (result.error && "fixture_uid" in prepared.fields && isMissingFixtureColumn(result.error)) {
    // Before migration 014: keep working with the derived match slug only.
    const { fixture_uid: _dropped, ...withoutUid } = prepared.fields;
    void _dropped;
    result = await admin
      .from("accuracy_items")
      .insert({ ...withoutUid, created_by: user.id })
      .select()
      .single();
    warning = MIGRATION_014_NOTE;
  }
  if (result.error) return bad(result.error.message, 500);
  return NextResponse.json({ item: result.data, fixture: prepared.fixture, warning });
}

// PUT /api/admin/accuracy/items  { id, kind, sport_id, title, round_id?, category_id?, video_url?, fixture_uid? }
export async function PUT(request: Request) {
  const user = await verifyAdmin();
  if (!user) return forbidden();
  const body = await request.json().catch(() => null);
  if (!body || !isUuid(body.id)) return bad("id is required");
  const admin = createAdminClient();
  const existing = await loadExistingLink(admin, body.id);
  if (!existing.exists) return bad("Item not found", 404);
  const checked = cleanItemInput(body, await categoryInfo(admin, body.category_id));
  if (!checked.ok) return bad(checked.error);
  const prepared = await prepareFixtureFields(checked.fields, existing);
  if (!prepared.ok) return bad(prepared.error, prepared.status);
  let warning = prepared.warning;
  let result = await admin
    .from("accuracy_items")
    .update({ ...prepared.fields, updated_at: new Date().toISOString() })
    .eq("id", body.id);
  if (result.error && "fixture_uid" in prepared.fields && isMissingFixtureColumn(result.error)) {
    const { fixture_uid: _dropped, ...withoutUid } = prepared.fields;
    void _dropped;
    result = await admin
      .from("accuracy_items")
      .update({ ...withoutUid, updated_at: new Date().toISOString() })
      .eq("id", body.id);
    warning = MIGRATION_014_NOTE;
  }
  if (result.error) return bad(result.error.message, 500);
  return NextResponse.json({ success: true, fixture: prepared.fixture, warning });
}

// DELETE /api/admin/accuracy/items?id=...
// Refused (409) while the item is in any learning path.
export async function DELETE(request: Request) {
  const user = await verifyAdmin();
  if (!user) return forbidden();
  const id = new URL(request.url).searchParams.get("id");
  if (!isUuid(id)) return bad("id is required");
  const admin = createAdminClient();
  const paths = await pathsUsing(admin, id);
  if (paths.length > 0) {
    return NextResponse.json(
      {
        error: `This item is in ${paths.length === 1 ? "a learning path" : `${paths.length} learning paths`}: ${paths
          .map((p) => p.title)
          .join(", ")}. Remove it from the path first.`,
        paths,
      },
      { status: 409 }
    );
  }
  const { error } = await admin.from("accuracy_items").delete().eq("id", id);
  if (error) {
    if (error.code === "23503") {
      return bad("This item is still in a learning path. Remove it from the path first.", 409);
    }
    return bad(error.message, 500);
  }
  return NextResponse.json({ success: true });
}
