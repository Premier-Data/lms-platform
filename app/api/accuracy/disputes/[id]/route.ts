import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getViewer, unauthorized } from "@/lib/accuracy/auth";
import { handleDisputePatch } from "@/lib/accuracy/disputes/handlers";
import { defaultNotifier } from "@/lib/accuracy/disputes/notify";
import { readJson } from "@/lib/accuracy/http";

// PATCH /api/accuracy/disputes/[id]  (admin or super_admin)
//   { action: "resolve", status: "confirmed" | "denied", note?, master_change?: "none" }
//   { action: "delete" } | { action: "restore" }
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (!viewer) return unauthorized();
  const { id } = await ctx.params;
  const body = await readJson(request, 20_000);
  if (!body) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  const r = await handleDisputePatch(
    { session: await createClient(), admin: createAdminClient(), viewer, notify: defaultNotifier },
    id,
    body
  );
  return NextResponse.json(r.body, { status: r.status });
}
