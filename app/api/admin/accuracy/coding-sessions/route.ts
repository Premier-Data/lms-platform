import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/accuracy/auth";
import { loadCoderIds } from "@/lib/accuracy/coder-ids";
import { isMatchSlug, isToolUserId, listSessions } from "@/lib/accuracy/coding-tool/client";
import { toolFailure } from "@/lib/accuracy/coding-tool/fetch-export";
import { pickSession } from "@/lib/accuracy/coding-tool/select-session";
import { isUuid } from "@/lib/accuracy/structure";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

// GET /api/admin/accuracy/coding-sessions?step_id=...&user_id=...
//   or ?match_slug=pd-815-32797&coding_user_id=...
// Lists the coder's sessions for the match and says which one a grade would use.
export async function GET(request: Request) {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;
  const params = new URL(request.url).searchParams;
  const stepId = params.get("step_id");
  let matchSlug = params.get("match_slug");
  let codingUserId = params.get("coding_user_id");

  if (stepId !== null) {
    const userId = params.get("user_id");
    if (!isUuid(stepId)) return bad("step_id is invalid");
    if (!isUuid(userId)) return bad("user_id is required");
    const admin = createAdminClient();
    const { data: step } = await admin.from("path_accuracy_steps").select("item_id").eq("id", stepId).maybeSingle();
    if (!step) return bad("Step not found", 404);
    const { data: item } = await admin
      .from("accuracy_items")
      .select("match_slug")
      .eq("id", step.item_id)
      .maybeSingle();
    matchSlug = (item as { match_slug?: string | null } | null)?.match_slug ?? null;
    if (!matchSlug) return bad("This item has no match slug");
    codingUserId = codingUserId || (await loadCoderIds(admin, [userId])).get(userId) || null;
    if (!codingUserId) return bad("No coding-tool ID stored for this learner");
  }

  if (!isMatchSlug(matchSlug)) return bad("match_slug is invalid");
  if (!isToolUserId(codingUserId)) return bad("coding_user_id is invalid");

  try {
    const list = await listSessions({ matchSlug, userId: codingUserId });
    const pick = pickSession(list, { userId: codingUserId, matchSlug });
    return NextResponse.json({
      match_slug: matchSlug,
      coding_user_id: codingUserId,
      sessions: list.map((s) => ({
        id: s.id,
        name: (s as { name?: string | null }).name ?? null,
        kind: s.kind,
        userName: s.userName ?? null,
        official: !!s.official,
        eventCount: s.eventCount,
        updatedAt: s.updatedAt,
      })),
      picked: pick.ok ? { id: pick.session.id, reason: pick.reason } : null,
    });
  } catch (e) {
    const f = toolFailure(e);
    return bad(f.error, f.status);
  }
}