import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/accuracy/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_TOLERANCE } from "@/lib/accuracy/compare/grade";
import { gradeAttempt } from "@/lib/accuracy/grade-attempt";
import { MAX_UPLOAD_BYTES, parseMasterJson } from "@/lib/accuracy/master-json";
import { isUuid } from "@/lib/accuracy/structure";
import { loadCoderIds, setCoderId } from "@/lib/accuracy/coder-ids";
import { isSessionId, isToolUserId } from "@/lib/accuracy/coding-tool/client";
import { fetchLearnerExport } from "@/lib/accuracy/coding-tool/fetch-export";
import { resolveScope, type Template } from "@/lib/accuracy/templates";

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

// POST /api/admin/accuracy/grade  (multipart)
//   step_id, user_id (the learner), tolerance (seconds, default 3), and either
//     file (learner JSON, max 4 MB), or
//     source=tool with optional session_id and coding_user_id: the session is fetched from the
//     coding tool. The converted JSON is stored like an uploaded file, so regrading never
//     calls the tool again.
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
  const fromTool = form.get("source") === "tool";
  const sessionIdRaw = form.get("session_id");
  const codingUserRaw = form.get("coding_user_id");
  const sessionId = typeof sessionIdRaw === "string" && sessionIdRaw.trim() ? sessionIdRaw.trim() : null;
  const codingUserId = typeof codingUserRaw === "string" && codingUserRaw.trim() ? codingUserRaw.trim() : null;
  if (!fromTool) {
    if (!(file instanceof File)) return bad("file is required");
    if (file.size > MAX_UPLOAD_BYTES) return bad("File is larger than 4 MB", 413);
  } else {
    if (sessionId && !isSessionId(sessionId)) return bad("session_id is invalid");
    if (codingUserId && !isToolUserId(codingUserId)) return bad("coding_user_id is invalid");
  }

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

  let learnerJson: string;
  let learnerFileName: string;
  if (fromTool) {
    const { data: slugRow } = await admin
      .from("accuracy_items")
      .select("match_slug")
      .eq("id", step.item_id)
      .maybeSingle();
    const matchSlug = (slugRow as { match_slug?: string | null } | null)?.match_slug ?? null;
    if (!matchSlug) return bad("This item has no match slug");
    const stored = (await loadCoderIds(admin, [learnerId])).get(learnerId) ?? null;
    const useId = codingUserId ?? stored;
    if (!useId && !sessionId) return bad("No coding-tool ID stored for this learner");
    const fetched = await fetchLearnerExport({
      matchSlug,
      codingUserId: useId,
      sessionId,
      sportKey: sport.key as string,
    });
    if (!fetched.ok) return bad(fetched.error, fetched.status);
    // A new id typed by the admin is remembered for next time. A pasted session id alone is not.
    if (codingUserId && codingUserId !== stored) {
      const saved = await setCoderId(admin, learnerId, codingUserId);
      if (!saved.ok) return bad(saved.error, saved.status);
    }
    learnerJson = fetched.json;
    learnerFileName = `api:${fetched.sessionId}`;
  } else {
    const parsed = parseMasterJson(await (file as File).text(), sport.key as string);
    if (!parsed.ok) return bad(parsed.error);
    learnerJson = parsed.json;
    learnerFileName = (file as File).name || "learner.json";
  }

  const graded = gradeAttempt({
    masterJson: master.master_json as string,
    learnerJson,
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
      learner_file_name: learnerFileName,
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
    .insert({ result_id: row.id, learner_json: learnerJson });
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
