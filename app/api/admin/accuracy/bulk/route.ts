import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { MAX_UPLOAD_BYTES, parseMasterJson } from "@/lib/accuracy/master-json";
import { cleanItemInput } from "@/lib/accuracy/items";
import { planBulk, type BulkExisting } from "@/lib/accuracy/bulk";
import { cleanName, cleanVideoUrl, isStepKind, isUuid } from "@/lib/accuracy/structure";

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

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

function field(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v.trim() : "";
}

// POST /api/admin/accuracy/bulk   (multipart/form-data)
//   sport_id, kind, video_url?, round_id | round_name, file? (master JSON, max 4 MB)
// Specific stat checks: one item per category template of the sport.
// Golden and practice: one item. Existing combinations are skipped.
// Items are inserted one by one (no transaction), so a failure is reported
// per item and the rest are kept. Re-running the same request is safe.
export async function POST(request: Request) {
  const user = await verifyAdmin();
  if (!user) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const form = await request.formData().catch(() => null);
  if (!form) return bad("Invalid body");

  const kind = field(form, "kind");
  const sportId = field(form, "sport_id");
  if (!isStepKind(kind)) return bad("Invalid kind");
  if (!isUuid(sportId)) return bad("A sport is required");
  const video = cleanVideoUrl(field(form, "video_url") || null);
  if (video === undefined) return bad("Video URL must be an http(s) link");
  const roundIdInput = field(form, "round_id");
  const roundNameInput = cleanName(field(form, "round_name"));
  if (roundIdInput ? !isUuid(roundIdInput) : !roundNameInput) {
    return bad("A round is required");
  }

  const admin = createAdminClient();
  const { data: sport } = await admin
    .from("accuracy_sports")
    .select("id, key")
    .eq("id", sportId)
    .maybeSingle();
  if (!sport) return bad("Sport not found", 404);

  // Validate the master before anything is written.
  const file = form.get("file");
  let masterJson: string | null = null;
  let masterName = "master.json";
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_UPLOAD_BYTES) return bad("File is larger than 4 MB", 413);
    const parsed = parseMasterJson(await file.text(), (sport.key as string | undefined) ?? null);
    if (!parsed.ok) return bad(parsed.error);
    masterJson = parsed.json;
    masterName = file.name || masterName;
  }

  let templates: { id: string; name: string }[] = [];
  if (kind === "specific_stats") {
    const { data } = await admin
      .from("accuracy_stat_categories")
      .select("id, name, position")
      .eq("sport_id", sportId)
      .order("position", { ascending: true })
      .order("name", { ascending: true });
    templates = (data ?? []) as { id: string; name: string }[];
    if (templates.length === 0) return bad("This sport has no category templates yet");
  }

  // Resolve the round: an existing one, or find / create it by name.
  const { data: roundRows, error: roundsError } = await admin
    .from("accuracy_rounds")
    .select("id, name, position");
  if (roundsError) return bad(roundsError.message, 500);
  const rounds = (roundRows ?? []) as { id: string; name: string; position: number }[];
  let round = roundIdInput
    ? rounds.find((r) => r.id === roundIdInput)
    : rounds.find((r) => r.name.trim().toLowerCase() === (roundNameInput ?? "").toLowerCase());
  if (roundIdInput && !round) return bad("Round not found", 404);
  if (!round) {
    const position = rounds.reduce((m, r) => Math.max(m, r.position ?? -1), -1) + 1;
    const { data: created, error } = await admin
      .from("accuracy_rounds")
      .insert({ name: roundNameInput, position })
      .select()
      .single();
    if (error || !created) return bad(error?.message ?? "Could not create the round", 500);
    round = created as { id: string; name: string; position: number };
  }

  const { data: existingRows, error: existingError } = await admin
    .from("accuracy_items")
    .select("title, round_id, category_id")
    .eq("sport_id", sportId)
    .eq("kind", kind);
  if (existingError) return bad(existingError.message, 500);

  const plan = planBulk({
    kind,
    roundName: round.name,
    roundId: round.id,
    templates,
    existing: (existingRows ?? []) as BulkExisting[],
  });

  const created: { id: string; title: string }[] = [];
  const failed: { title: string; error: string }[] = [];
  for (const p of plan.create) {
    const checked = cleanItemInput(
      {
        kind,
        sport_id: sportId,
        title: p.title,
        round_id: p.round_id,
        category_id: p.category_id,
        video_url: video,
      },
      { sport_id: sportId }
    );
    if (!checked.ok) {
      failed.push({ title: p.title, error: checked.error });
      continue;
    }
    const { data: item, error } = await admin
      .from("accuracy_items")
      .insert({ ...checked.fields, created_by: user.id })
      .select()
      .single();
    if (error || !item) {
      failed.push({ title: p.title, error: error?.message ?? "Could not create the item" });
      continue;
    }
    if (masterJson !== null) {
      const { error: masterError } = await admin.from("accuracy_item_masters").upsert({
        item_id: item.id,
        file_name: masterName,
        master_json: masterJson,
        uploaded_by: user.id,
        uploaded_at: new Date().toISOString(),
      });
      if (masterError) {
        // Roll the item back so a retry creates it with its master.
        await admin.from("accuracy_items").delete().eq("id", item.id);
        failed.push({ title: p.title, error: `Master not saved: ${masterError.message}` });
        continue;
      }
    }
    created.push({ id: item.id as string, title: p.title });
  }

  return NextResponse.json({
    round: { id: round.id, name: round.name },
    created,
    skipped: plan.skipped,
    failed,
    master: masterJson !== null,
  });
}
