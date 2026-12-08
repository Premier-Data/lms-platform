import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/accuracy/auth";
import { isMatchSlug, isSessionId } from "@/lib/accuracy/coding-tool/client";
import { fetchMasterExport } from "@/lib/accuracy/coding-tool/fetch-export";
import { planRow } from "@/lib/accuracy/master-import";
import { parseMasterJson } from "@/lib/accuracy/master-json";
import { saveMaster } from "@/lib/accuracy/save-master";
import { isUuid } from "@/lib/accuracy/structure";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

// POST /api/admin/accuracy/masters/fetch  { item_id, match_slug?, session_id?, confirm_replace? }
// Fetches the master ("stats") session of the match from the coding tool and saves it as the
// item's master, the same way an upload does. Unknown stats fail with 422 and nothing is saved. An existing master is replaced only with confirm_replace: true (409 otherwise).
export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return bad("Invalid body");
  const { item_id: itemId, match_slug: slugIn, session_id: sessionIn, confirm_replace: confirmReplace } = body as Record<string, unknown>;
  if (!isUuid(itemId)) return bad("item_id is required");
  const sessionId = typeof sessionIn === "string" && sessionIn.trim() ? sessionIn.trim() : null;
  if (sessionId && !isSessionId(sessionId)) return bad("session_id is invalid");
  const suppliedSlug = typeof slugIn === "string" && slugIn.trim() ? slugIn.trim() : null;
  if (suppliedSlug && !isMatchSlug(suppliedSlug)) return bad("Match slug must look like pd-815-32797");

  const admin = createAdminClient();
  const { data: item } = await admin.from("accuracy_items").select("id, sport_id").eq("id", itemId).maybeSingle();
  if (!item) return bad("Item not found", 404);
  const { data: slugRow } = await admin.from("accuracy_items").select("match_slug").eq("id", itemId).maybeSingle();
  const storedSlug = (slugRow as { match_slug?: string | null } | null)?.match_slug ?? null;
  const matchSlug = suppliedSlug ?? storedSlug;
  if (!matchSlug) return bad("This item has no match slug");
  const { data: sport } = await admin.from("accuracy_sports").select("key").eq("id", item.sport_id).maybeSingle();
  const sportKey = (sport?.key as string | undefined) ?? null;

  const fetched = await fetchMasterExport({ matchSlug, sessionId, sportKey });
  if (!fetched.ok) return bad(fetched.error, fetched.status);
  const parsed = parseMasterJson(fetched.json, sportKey);
  if (!parsed.ok) return bad(parsed.error, 422);

  // Never replace an existing master silently: the admin has to confirm.
  const { data: current } = await admin.from("accuracy_item_masters").select("file_name").eq("item_id", itemId).maybeSingle();
  const currentFile = (current?.file_name as string | undefined) ?? null;
  const plan = planRow({ currentFile, confirmReplace: confirmReplace === true });
  if (!plan.write) {
    return NextResponse.json(
      { error: "This check already has a master. Confirm to replace it.", will_replace: true, current_file: currentFile },
      { status: 409 }
    );
  }

  const fileName = `api:${fetched.sessionId}`;
  const saved = await saveMaster(admin, { itemId, fileName, json: parsed.json, userId: auth.viewer.userId });
  if (!saved.ok) return bad(saved.error, 500);

  if (suppliedSlug && suppliedSlug !== storedSlug) {
    const { error } = await admin
      .from("accuracy_items")
      .update({ match_slug: suppliedSlug, updated_at: new Date().toISOString() })
      .eq("id", itemId);
    if (error) return bad(error.message, 500);
  }
  return NextResponse.json({ success: true, file_name: fileName, stats: parsed.stats });
}