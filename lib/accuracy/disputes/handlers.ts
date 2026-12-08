// Route logic for the dispute routes, with the clients passed in so tests can use fakes.
// The route files only read the session, build the clients and call these.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Viewer } from "../auth";
import { ATTEMPT_COLUMNS, itemIdOfStep, loadAttemptInputs, type AttemptRow } from "../attempt-inputs";
import { gradeAttempt } from "../grade-attempt";
import { parsePositiveInt } from "../http";
import { whenLive } from "../live-results";
import { isAnchored } from "../master-merge";
import { COMMENT_MAX_PER_DISPUTE, buildCommentRow, toCommentDto, validateCommentBody, type CommentRow } from "./comments";
import { DISPUTE_COLUMNS, toDisputeDto, type DisputeRow } from "./dispute-dto";
import { adminUserIds, notificationText, sendNotifications, type Notifier } from "./notify";
import { canRaise, canResolve } from "./permissions";
import type { Instance } from "../compare/xml-compare";

export type HandlerResult = { status: number; body: Record<string, unknown> };

const res = (status: number, body: Record<string, unknown>): HandlerResult => ({ status, body });
const err = (status: number, error: string, extra: Record<string, unknown> = {}) => res(status, { error, ...extra });

export type Deps = {
  session: SupabaseClient;
  admin: SupabaseClient;
  viewer: Viewer;
  notify: Notifier;
};

const CATEGORIES = ["player_identification", "stat_difference", "timing_comparison"] as const;
const SIDES = ["master", "analyst"] as const;
type Side = (typeof SIDES)[number];

const str = (v: unknown, max: number): string | null | undefined =>
  v === undefined || v === null ? undefined : typeof v === "string" && v.trim().length <= max ? v.trim() : null;

function playerLabel(i: Instance): string | null {
  return i.playerNumber != null ? `#${i.playerNumber}` : i.playerRaw || null;
}

/** POST /api/accuracy/disputes */
export async function handleDisputePost(deps: Deps, body: Record<string, unknown>): Promise<HandlerResult> {
  const { session, admin, viewer } = deps;
  const checkNo = parsePositiveInt(body.check_no);
  const instanceId = body.instance_id;
  const side = body.side;
  if (checkNo == null) return err(400, "invalid_check_no");
  if (typeof instanceId !== "string" || instanceId.length < 1 || instanceId.length > 120) return err(400, "invalid_instance_id");
  if (typeof side !== "string" || !(SIDES as readonly string[]).includes(side)) return err(400, "invalid_side");
  const reason = str(body.reason, 1000);
  if (reason === null) return err(400, "invalid_reason");
  const category = body.category ?? undefined;
  if (category !== undefined && (typeof category !== "string" || !(CATEGORIES as readonly string[]).includes(category))) {
    return err(400, "invalid_category");
  }

  // RLS: another learner's attempt is not visible, so it is a 404 and its existence is not leaked.
  // A deleted check is a 404 for learners, like another learner's check.
  const { data: row } = await whenLive((live) => {
    const q = session.from("accuracy_results").select(ATTEMPT_COLUMNS).eq("check_no", checkNo);
    return (live && !viewer.isAdmin ? q.is("deleted_at", null) : q).maybeSingle();
  });
  if (!row) return err(404, "Check not found");
  const attempt = row as unknown as AttemptRow;
  const isOwner = attempt.user_id === viewer.userId;

  const { data: existing } = await admin
    .from("accuracy_disputes")
    .select(DISPUTE_COLUMNS)
    .eq("result_id", attempt.id)
    .eq("instance_id", instanceId)
    .eq("side", side)
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  const prev = existing as unknown as DisputeRow | null;
  // A deleted or resolved dispute stays as it is. Admins restore through PATCH.
  if (prev && (prev.deleted_at != null || prev.status !== "open")) {
    return res(200, { dispute: toDisputeDto(prev, checkNo) });
  }
  // An open dispute was validated when it was created, so an empty update needs no regrade.
  if (prev && !reason && !category) return res(200, { dispute: toDisputeDto(prev, checkNo) });
  const inputs = await loadAttemptInputs(admin, attempt);
  if (!inputs) return err(409, "data_unavailable");
  if (!isAnchored(inputs.masterJson) || !isAnchored(inputs.learnerJson)) return err(422, "instance_not_anchored");
  const graded = gradeAttempt({
    masterJson: inputs.masterJson,
    learnerJson: inputs.learnerJson,
    tolerance: inputs.tolerance,
    masterFileName: inputs.masterFileName,
    sportKey: inputs.sportKey,
    statCodes: inputs.statCodes,
  });
  const found = graded?.result.rows.find((r) => r[side as Side]?.id === instanceId);
  const instance = found?.[side as Side];
  if (!found || !instance) return err(422, "instance_not_found");

  if (!canRaise({ userId: viewer.userId, isAdmin: viewer.isAdmin }, { isOwner }, found.status)) {
    return err(403, "Forbidden");
  }

  if (prev) {
    const patch: Record<string, unknown> = {};
    if (reason) patch.reason = reason;
    if (category) patch.category = category;
    const { data, error } = await admin
      .from("accuracy_disputes")
      .update(patch)
      .eq("id", prev.id)
      .select(DISPUTE_COLUMNS)
      .single();
    if (error || !data) {
      console.error("dispute update failed", error);
      return err(500, "Could not save the dispute");
    }
    return res(200, { dispute: toDisputeDto(data as unknown as DisputeRow, checkNo) });
  }

  const { data: created, error } = await admin
    .from("accuracy_disputes")
    .insert({
      result_id: attempt.id,
      instance_id: instanceId,
      side,
      stat: instance.stat || null,
      player: playerLabel(instance),
      team: instance.team || null,
      code_time: instance.mid,
      raised_by: viewer.fullName,
      raised_by_user_id: viewer.userId,
      reason: reason || null,
      category: category ?? null,
      status: "open",
    })
    .select(DISPUTE_COLUMNS)
    .single();
  if (error || !created) {
    if (error && /duplicate|unique/i.test(error.message)) return err(409, "already_flagged");
    console.error("dispute insert failed", error);
    return err(500, "Could not save the dispute");
  }
  const admins = await adminUserIds(admin);
  const text = notificationText("raised", { name: viewer.fullName, check: checkNo });
  await sendNotifications(
    deps.notify,
    admins.filter((id) => id !== viewer.userId).map((userId) => ({ userId, ...text, link: "/accuracy/disputes" }))
  );
  return res(201, { dispute: toDisputeDto(created as unknown as DisputeRow, checkNo) });
}

async function loadDispute(admin: SupabaseClient, id: number) {
  const { data } = await admin.from("accuracy_disputes").select(`${DISPUTE_COLUMNS}, raised_by_user_id`).eq("id", id).maybeSingle();
  return (data as unknown as (DisputeRow & { raised_by_user_id: string }) | null) ?? null;
}

async function checkNoOfResult(admin: SupabaseClient, resultId: string): Promise<{ checkNo: number; stepId: string; userId: string } | null> {
  const { data } = await admin.from("accuracy_results").select("check_no, step_id, user_id").eq("id", resultId).maybeSingle();
  const r = data as { check_no: number; step_id: string; user_id: string } | null;
  return r ? { checkNo: r.check_no, stepId: r.step_id, userId: r.user_id } : null;
}

/** The version number of the newest supervisor edit of the item made since the dispute was raised. */
export async function linkedMasterVersion(admin: SupabaseClient, itemId: string, disputeCreatedAt: string): Promise<number | null> {
  const { data } = await admin
    .from("accuracy_master_versions")
    .select("version, created_at, source")
    .eq("item_id", itemId)
    .eq("source", "edit")
    .gte("created_at", disputeCreatedAt)
    .order("version", { ascending: false })
    .limit(1);
  const rows = (data ?? []) as { version: number }[];
  return rows.length ? rows[0].version : null;
}

/** PATCH /api/accuracy/disputes/[id] */
export async function handleDisputePatch(deps: Deps, idRaw: string, body: Record<string, unknown>): Promise<HandlerResult> {
  const { admin, viewer } = deps;
  if (!canResolve({ userId: viewer.userId, isAdmin: viewer.isAdmin })) return err(403, "Forbidden");
  const id = parsePositiveInt(idRaw);
  if (id == null) return err(400, "invalid_id");
  const action = body.action;
  if (action !== "resolve" && action !== "delete" && action !== "restore") return err(400, "invalid_action");
  const d = await loadDispute(admin, id);
  if (!d) return err(404, "Dispute not found");
  const info = await checkNoOfResult(admin, d.result_id);
  if (!info) return err(404, "Dispute not found");

  if (action === "delete" || action === "restore") {
    const patch =
      action === "delete"
        ? { deleted_at: new Date().toISOString(), deleted_by: viewer.fullName }
        : { deleted_at: null, deleted_by: null };
    const { data, error } = await admin.from("accuracy_disputes").update(patch).eq("id", id).select(DISPUTE_COLUMNS).single();
    if (error || !data) {
      console.error("dispute update failed", error);
      return err(500, "Could not update the dispute");
    }
    return res(200, { dispute: toDisputeDto(data as unknown as DisputeRow, info.checkNo) });
  }

  const status = body.status;
  if (status !== "confirmed" && status !== "denied") return err(400, "invalid_status");
  const note = str(body.note, 1000);
  if (note === null) return err(400, "invalid_note");
  if (status === "confirmed" && body.master_change !== "none") return err(400, "master_change_required");
  if (d.deleted_at != null || d.status !== "open") return err(409, "already_resolved", { status: d.status });

  let resolvedVersion: number | null = null;
  if (status === "confirmed") {
    const itemId = await itemIdOfStep(admin, info.stepId);
    if (itemId) resolvedVersion = await linkedMasterVersion(admin, itemId, d.created_at);
  }
  const { data: updated, error } = await admin
    .from("accuracy_disputes")
    .update({
      status,
      resolved_by: viewer.fullName,
      resolved_by_user_id: viewer.userId,
      resolved_at: new Date().toISOString(),
      resolution_note: note || null,
      resolved_master_version: resolvedVersion,
    })
    .eq("id", id)
    .eq("status", "open")
    .is("deleted_at", null)
    .select(DISPUTE_COLUMNS);
  if (error) {
    console.error("dispute resolve failed", error);
    return err(500, "Could not resolve the dispute");
  }
  const rows = (updated ?? []) as unknown as DisputeRow[];
  if (rows.length === 0) {
    const now = await loadDispute(admin, id);
    return err(409, "already_resolved", { status: now?.status ?? d.status });
  }
  const text = notificationText(status === "confirmed" ? "accepted" : "rejected", { name: viewer.fullName, check: info.checkNo });
  await sendNotifications(deps.notify, [{ userId: d.raised_by_user_id, ...text, link: `/accuracy/compare?check=${info.checkNo}` }]);
  return res(200, { dispute: toDisputeDto(rows[0], info.checkNo) });
}

/** The dispute through the session client: RLS decides whether the viewer may see it. */
async function visibleDispute(session: SupabaseClient, id: number) {
  const { data } = await session
    .from("accuracy_disputes")
    .select("id, result_id, raised_by_user_id, deleted_at")
    .eq("id", id)
    .maybeSingle();
  return (data as { id: number; result_id: string; raised_by_user_id: string; deleted_at: string | null } | null) ?? null;
}

/** GET /api/accuracy/disputes/[id]/comments */
export async function handleCommentsGet(deps: Pick<Deps, "session">, idRaw: string): Promise<HandlerResult> {
  const id = parsePositiveInt(idRaw);
  if (id == null) return err(400, "invalid_id");
  const dispute = await visibleDispute(deps.session, id);
  if (!dispute) return err(403, "forbidden");
  const { data, error } = await deps.session
    .from("accuracy_dispute_comments")
    .select("id, author_name, author_role, body, created_at")
    .eq("dispute_id", id)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(COMMENT_MAX_PER_DISPUTE);
  if (error) {
    console.error("load comments failed", error);
    return err(500, "Could not load the comments");
  }
  return res(200, { comments: ((data ?? []) as CommentRow[]).map(toCommentDto) });
}

/** POST /api/accuracy/disputes/[id]/comments */
export async function handleCommentsPost(deps: Deps, idRaw: string, body: Record<string, unknown>): Promise<HandlerResult> {
  const { session, admin, viewer } = deps;
  const id = parsePositiveInt(idRaw);
  if (id == null) return err(400, "invalid_id");
  const v = validateCommentBody(body.body);
  if (!v.ok) return err(400, v.error);
  const dispute = await visibleDispute(session, id);
  if (!dispute) return err(403, "forbidden");
  if (dispute.deleted_at != null) return err(409, "dispute_deleted");
  const { count } = await admin
    .from("accuracy_dispute_comments")
    .select("id", { count: "exact", head: true })
    .eq("dispute_id", id);
  if ((count ?? 0) >= COMMENT_MAX_PER_DISPUTE) return err(409, "comment_limit");
  const { data, error } = await admin
    .from("accuracy_dispute_comments")
    .insert(buildCommentRow(id, v.body, viewer))
    .select("id, author_name, author_role, body, created_at")
    .single();
  if (error || !data) {
    console.error("add comment failed", error);
    return err(500, "Could not save the comment");
  }
  const info = await checkNoOfResult(admin, dispute.result_id);
  const text = notificationText("comment", { name: viewer.fullName, check: info?.checkNo ?? 0 });
  let recipients: string[];
  if (viewer.isAdmin) recipients = [dispute.raised_by_user_id, info?.userId ?? ""];
  else recipients = await adminUserIds(admin);
  await sendNotifications(
    deps.notify,
    [...new Set(recipients)]
      .filter((u) => u && u !== viewer.userId)
      .map((userId) => ({ userId, ...text, link: "/accuracy/disputes" }))
  );
  return res(201, { comment: toCommentDto(data as CommentRow) });
}
