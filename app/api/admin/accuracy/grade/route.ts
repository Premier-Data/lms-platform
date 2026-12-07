import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/accuracy/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_TOLERANCE } from "@/lib/accuracy/compare/grade";
import { gradeAttempt } from "@/lib/accuracy/grade-attempt";
import { MAX_UPLOAD_BYTES, parseMasterJson } from "@/lib/accuracy/master-json";
import { isUuid } from "@/lib/accuracy/structure";
import { resolveScope, type Template } from "@/lib/accuracy/templates";

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

// POST /api/admin/accuracy/grade  (multipart)
//   step_id, user_id (the learner), file (learner JSON, max 4 MB), tolerance (seconds, default 3)
// Grades the learner JSON against the master JSON of the step's accuracy item on the server and
// records the result as a new attempt. Only the summary is returned: neither JSON file nor
// any row-level answers leave this route. (The comparison page reads the rows, including the
// master rows, through GET /api/accuracy/checks/[checkNo] after an ownership or admin check.)
export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;
  const { viewer } = auth;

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
    .select("file_name, master_json, version")
    .eq("item_id", step.item_id)
    .maybeSingle();
  if (!master) return bad("This item has no master JSON yet");
  // The master version the attempt is graded against (null before migration 009).
  const masterVersion = typeof master.version === "number" ? master.version : null;
  let masterVersionId: string | null = null;
  if (masterVersion != null) {
    const { data: vrow, error: vError } = await admin
      .from("accuracy_master_versions")
      .select("id")
      .eq("item_id", step.item_id)
      .eq("version", masterVersion)
      .maybeSingle();
    // Never store a version number without its version row: the attempt would look like a legacy one.
    if (vError) return bad(vError.message, 500);
    masterVersionId = (vrow as { id: string } | null)?.id ?? null;
    if (!masterVersionId) return bad("The current master version is unavailable", 409);
  }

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

  const graded = gradeAttempt({
    masterJson: master.master_json as string,
    learnerJson: parsed.json,
    tolerance,
    masterFileName: master.file_name as string,
    sportKey: sport.key as string,
    statCodes,
  });
  if (!graded) return bad("The master has no gradeable events for this step");
  const { result, columns } = graded;
  const s = result.summary;

  const { data: row, error } = await admin
    .from("accuracy_results")
    .insert({
      step_id: stepId,
      user_id: learnerId,
      graded_by: viewer.userId,
      master_file_name: master.file_name as string,
      learner_file_name: file.name || "learner.json",
      tolerance,
      ...columns,
      stats_compared: statCodes,
      sport_id: item.sport_id,
      template_id: scope.templateId,
      master_version_id: masterVersionId,
      graded_with_version: masterVersion,
    })
    .select("id, check_no, created_at")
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
      check_no: (row as { check_no?: number }).check_no ?? null,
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
