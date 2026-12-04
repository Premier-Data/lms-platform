import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { MAX_UPLOAD_BYTES, parseMasterJson } from "@/lib/accuracy/master-json";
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

// POST /api/admin/accuracy/stats-from-json (multipart: file, sport_id, save?)
// Lists the stat codes found in a JSON report for that sport (markers left out)
// and marks the ones the sport's stat list does not have yet. With save=1 those
// new codes are added to the sport's stat list. The report itself is not stored.
export async function POST(request: Request) {
  const user = await verifyAdmin();
  if (!user) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "file is required" }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: "File is larger than 4 MB" },
      { status: 413 }
    );
  }
  const sportId = form?.get("sport_id");
  if (!isUuid(sportId)) {
    return NextResponse.json({ error: "sport_id is required" }, { status: 400 });
  }
  const admin = createAdminClient();
  const { data: sport } = await admin
    .from("accuracy_sports")
    .select("id, key")
    .eq("id", sportId)
    .maybeSingle();
  if (!sport) return NextResponse.json({ error: "Sport not found" }, { status: 404 });
  const parsed = parseMasterJson(await file.text(), sport.key as string);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const { data: known } = await admin
    .from("accuracy_sport_stats")
    .select("code")
    .eq("sport_id", sportId);
  const have = new Set((known ?? []).map((r) => String(r.code).toLowerCase()));
  const found = parsed.statsFound.map((s) => ({ ...s, isNew: !have.has(s.code.toLowerCase()) }));
  let added = 0;
  if (form?.get("save") === "1") {
    const rows = found
      .filter((s) => s.isNew)
      .map((s) => ({ sport_id: sportId, code: s.code, name: s.name, group_name: "Other" }));
    if (rows.length > 0) {
      const { error } = await admin.from("accuracy_sport_stats").insert(rows);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      added = rows.length;
    }
  }
  return NextResponse.json({ stats: found.map((s) => s.code), found, added });
}