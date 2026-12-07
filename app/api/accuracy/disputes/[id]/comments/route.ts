import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getViewer, unauthorized } from "@/lib/accuracy/auth";
import { handleCommentsGet, handleCommentsPost } from "@/lib/accuracy/disputes/handlers";
import { defaultNotifier } from "@/lib/accuracy/disputes/notify";
import { readJson } from "@/lib/accuracy/http";

// GET /api/accuracy/disputes/[id]/comments  - the raiser, the owner of the attempt or an admin
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (!viewer) return unauthorized();
  const { id } = await ctx.params;
  const r = await handleCommentsGet({ session: await createClient() }, id);
  return NextResponse.json(r.body, { status: r.status });
}

// POST /api/accuracy/disputes/[id]/comments  { body }
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (!viewer) return unauthorized();
  const { id } = await ctx.params;
  const body = await readJson(request, 20_000);
  if (!body) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  const r = await handleCommentsPost(
    { session: await createClient(), admin: createAdminClient(), viewer, notify: defaultNotifier },
    id,
    body
  );
  return NextResponse.json(r.body, { status: r.status });
}
