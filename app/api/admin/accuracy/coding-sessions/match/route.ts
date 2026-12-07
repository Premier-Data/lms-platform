import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/accuracy/auth";
import { loadPathLearners } from "@/lib/accuracy/admin-data";
import { getSession, isSessionId, isToolUserId, listSessions } from "@/lib/accuracy/coding-tool/client";
import { toolFailure } from "@/lib/accuracy/coding-tool/fetch-export";
import { resolveLearnerForSession } from "@/lib/accuracy/coding-tool/match-learner";
import { pickSession } from "@/lib/accuracy/coding-tool/select-session";
import { isUuid } from "@/lib/accuracy/structure";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const MAX_IDS = 50;
const CHUNK = 5;

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

type Entry = {
  input: string;
  codingUserId: string | null;
  userName: string | null;
  sessionId: string | null;
  learnerId: string | null;
  matchKind: "id" | "name" | "none" | "ambiguous";
  error?: string;
};

// POST /api/admin/accuracy/coding-sessions/match  { step_id, coding_user_ids: string[] }
// For each coding tool user id (or pasted session id) finds its session for the step's match and
// the LMS learner it belongs to: by stored coding ID first, then by exact name. Never guesses.
// The tool has no endpoint listing every session of a match, so only the ids given are looked up.
export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return bad("Invalid body");
  const { step_id: stepId, coding_user_ids: ids } = body as Record<string, unknown>;
  if (!isUuid(stepId)) return bad("step_id is required");
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_IDS) {
    return bad(`coding_user_ids must list 1 to ${MAX_IDS} ids`);
  }
  const inputs = ids.map((x) => (typeof x === "string" ? x.trim() : ""));
  if (!inputs.every((x) => isSessionId(x) || isToolUserId(x))) {
    return bad("coding_user_ids must be coding tool user ids or session ids");
  }

  const admin = createAdminClient();
  const { data: step } = await admin
    .from("path_accuracy_steps")
    .select("item_id, path_id")
    .eq("id", stepId)
    .maybeSingle();
  if (!step) return bad("Step not found", 404);
  const { data: item } = await admin.from("accuracy_items").select("match_slug").eq("id", step.item_id).maybeSingle();
  const matchSlug = (item as { match_slug?: string | null } | null)?.match_slug ?? null;
  if (!matchSlug) return bad("This item has no match slug");

  const learners = ((await loadPathLearners(admin, [step.path_id as string])).get(step.path_id as string) ?? []).map(
    (l) => ({ id: l.id, name: l.name, email: l.email, codingUserId: l.codingUserId ?? null })
  );

  async function one(input: string): Promise<Entry> {
    const none: Entry = { input, codingUserId: null, userName: null, sessionId: null, learnerId: null, matchKind: "none" };
    try {
      let meta: { id: string; userId: string; userName: string | null } | null = null;
      if (isSessionId(input)) {
        const api = await getSession(input);
        if (api.session.matchSlug !== matchSlug || api.session.kind === "stats") {
          return { ...none, error: `That session is not a learner session for ${matchSlug}` };
        }
        meta = { id: api.session.id, userId: api.session.userId, userName: api.session.userName ?? null };
      } else {
        const pick = pickSession(await listSessions({ matchSlug: matchSlug as string, userId: input }), {
          userId: input,
          matchSlug: matchSlug as string,
        });
        if (!pick.ok) return { ...none, codingUserId: input };
        meta = { id: pick.session.id, userId: pick.session.userId, userName: pick.session.userName ?? null };
      }
      const m = resolveLearnerForSession({ userId: meta.userId, userName: meta.userName }, learners);
      return {
        input,
        codingUserId: meta.userId,
        userName: meta.userName,
        sessionId: meta.id,
        learnerId: m.kind === "id" || m.kind === "name" ? m.learnerId : null,
        matchKind: m.kind,
      };
    } catch (e) {
      return { ...none, codingUserId: isSessionId(input) ? null : input, error: toolFailure(e).error };
    }
  }

  const results: Entry[] = [];
  for (let i = 0; i < inputs.length; i += CHUNK) {
    results.push(...(await Promise.all(inputs.slice(i, i + CHUNK).map(one))));
  }
  return NextResponse.json({ match_slug: matchSlug, results });
}