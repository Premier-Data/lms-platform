import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_TOLERANCE, gradeJsonPair } from "@/lib/accuracy/compare/grade";
import { MAX_UPLOAD_BYTES, parseMasterJson } from "@/lib/accuracy/master-json";
import { isUuid } from "@/lib/accuracy/structure";
import { resolveScope, type Template } from "@/lib/accuracy/templates";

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

// POST /api/admin/accuracy/grade  (multipart)
//   step_id, user_id (the learner), file (learner JSON, max 4 MB), tolerance (seconds, default 3)
// Grades the learner JSON against the master JSON of the step's accuracy item on the server and
// records the result as a new attempt. Only the summary is returned: neither
// JSON file nor any row-level answers leave the server.
export async function POST(request: Request) {
  const user = await verifyAdmin();
  if (!user) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const form = await request.formData().catch(() => null);
  if (!form) return bad("Expected multipart form data");
  const stepId = form.get("step_id");
  const learnerId = form.get("user_id");
  const file = form.get("file");
  if (!isUuid(stepId)) return bad("step_id is required");
  if (!isUuid(learnerId)) return bad("user_id is required");
  if (!(file instanceof File)) return bad("file is required");
  if (file.size > MAX_UPLOAD_BYTES) return bad("File is larger than 4 MB", 413);

  const rawTol = form.get("tolerance");
  let tolerance = DEFAULT_TOLERANCE;
  if (typeof rawTol === "string" && rawTol.trim() !== "") {
    const n = Number(rawTol);
    if (!Number.isFinite(n) || n < 0 || n > 60) {
      return bad("tolerance must be a number of seconds between 0 and 60");
    }
    tolerance = n;
  }

  const admin = createAdminClient();
  const { data: step } = await admin
    .from("path_accuracy_steps")
    .select("id, item_id")
    .eq("id", stepId)
    .maybeSingle();
  if (!step) return bad("Step not found", 404);
  const { data: item } = await admin
    .from("accuracy_items")
    .select("kind, sport_id, category_id")
    .eq("id", step.item_id)
    .maybeSingle();
  if (!item) return bad("Accuracy item not found", 404);

  const { data: learner } = await admin.auth.admin.getUserById(learnerId);
  if (!learner?.user) return bad("Learner not found", 404);

  const { data: master } = await admin
    .from("accuracy_item_masters")
    .select("file_name, master_json")
    .eq("item_id", step.item_id)
    .maybeSingle();
  if (!master) return bad("This item has no master JSON yet");

  // Stat scope: a specific stat item uses the stat codes of its category template
  // as they are now. Golden and practice items grade every stat of the sport.
  const { data: sport } = await admin
    .from("accuracy_sports")
    .select("key")
    .eq("id", item.sport_id)
    .maybeSingle();
  if (!sport) return bad("Sport not found", 409);
  let templates: Template[] = [];
  if (item.kind === "specific_stats" && item.category_id) {
    const { data: cat } = await admin
      .from("accuracy_stat_categories")
      .select("id, sport_id, name, stat_codes")
      .eq("id", item.category_id)
      .maybeSingle();
    if (cat) templates = [cat as Template];
  }
  const scope = resolveScope(item, templates);
  if (!scope.ok) return bad(scope.error, 409);
  const statCodes = scope.codes;

  const parsed = parseMasterJson(await file.text(), sport.key as string);
  if (!parsed.ok) return bad(parsed.error);

  const result = gradeJsonPair(master.master_json as string, parsed.json, {
    tolerance,
    masterFileName: master.file_name as string,
    sport: sport.key as string,
    statCodeScope: statCodes,
  });
  if (!result) return bad("The master has no gradeable events for this step");
  const s = result.summary;

  const { data: row, error } = await admin
    .from("accuracy_results")
    .insert({
      step_id: stepId,
      user_id: learnerId,
      graded_by: user.id,
      master_file_name: master.file_name as string,
      learner_file_name: file.name || "learner.json",
      tolerance,
      accuracy: s.accuracy,
      master_total: s.masterTotal,
      analyst_total: s.analystTotal,
      exact: s.exact,
      wrong_stat: s.wrongStat,
      wrong_player: s.wrongPlayer,
      wrong_team: s.wrongTeam,
      missed: s.missed,
      extra: s.extra,
      avg_time_drift: Number.isFinite(s.avgTimeDrift) ? s.avgTimeDrift : null,
      category_breakdown: result.byCategory,
      team_breakdown: result.byTeam,
      stats_compared: statCodes,
      sport_id: item.sport_id,
      template_id: scope.templateId,
    })
    .select("id, created_at")
    .single();
  if (error || !row) return bad(error?.message ?? "Could not save the result", 500);

  const { error: fileError } = await admin
    .from("accuracy_result_files")
    .insert({ result_id: row.id, learner_json: parsed.json });
  if (fileError) {
    // Keep the result and its learner file together: drop the result if the file cannot be saved.
    await admin.from("accuracy_results").delete().eq("id", row.id);
    return bad(fileError.message, 500);
  }

  return NextResponse.json({
    result: {
      id: row.id,
      created_at: row.created_at,
      accuracy: s.accuracy,
      master_total: s.masterTotal,
      analyst_total: s.analystTotal,
      exact: s.exact,
      wrong_stat: s.wrongStat,
      wrong_player: s.wrongPlayer,
      wrong_team: s.wrongTeam,
      missed: s.missed,
      extra: s.extra,
      avg_time_drift: s.avgTimeDrift,
      category_breakdown: result.byCategory,
      stats_compared: statCodes,
    },
  });
}
