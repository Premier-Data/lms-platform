import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getViewer, unauthorized } from "@/lib/accuracy/auth";
import { loadCheck } from "@/lib/accuracy/compare-data/load-check";
import { parsePositiveInt } from "@/lib/accuracy/http";

// GET /api/accuracy/checks/[checkNo]
// Everything the comparison page needs for one attempt. A learner gets only their own attempts
// (another learner's number is a 404). Admins and super admins get any attempt.
export async function GET(_request: Request, ctx: { params: Promise<{ checkNo: string }> }) {
  const viewer = await getViewer();
  if (!viewer) return unauthorized();
  const { checkNo: raw } = await ctx.params;
  const checkNo = parsePositiveInt(raw);
  if (checkNo == null) return NextResponse.json({ error: "Invalid check number" }, { status: 400 });
  const session = await createClient();
  const result = await loadCheck({ session, admin: createAdminClient(), viewer, checkNo });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.body, { headers: { "Cache-Control": "no-store" } });
}
