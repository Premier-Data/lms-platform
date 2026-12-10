import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/accuracy/auth";
import { handleFetchMaster } from "@/lib/accuracy/coder-api/handlers";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

// POST /api/admin/accuracy/masters/coder-fetch
//   { item_id, fixture_uid, mode: "preview" | "save", confirm_replace? }
// preview: fetch and convert, write nothing. save: write the master; 409 when the check already has one
// and confirm_replace is not true.
export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  const b = body as Record<string, unknown>;
  try {
    const out = await handleFetchMaster(createAdminClient(), {
      itemId: b.item_id,
      fixtureUid: b.fixture_uid,
      mode: b.mode,
      confirmReplace: b.confirm_replace,
      userId: auth.viewer.userId,
    });
    return NextResponse.json(out.body, { status: out.status });
  } catch {
    // Always answer with JSON so the page shows a message instead of failing silently.
    return NextResponse.json({ error: "The master could not be fetched because of a server error. Try again." }, { status: 500 });
  }
}
