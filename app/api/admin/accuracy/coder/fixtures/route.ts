import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/accuracy/auth";
import { handleListFixtures } from "@/lib/accuracy/coder-api/handlers";

export const dynamic = "force-dynamic";

// GET /api/admin/accuracy/coder/fixtures?from=YYYY-MM-DD&to=YYYY-MM-DD[&sport=Soccer]
// `to` is the day after the last day wanted; at most 31 days. Read-only call to the Coder API.
export async function GET(request: Request) {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;
  const q = new URL(request.url).searchParams;
  const out = await handleListFixtures({
    from: q.get("from") ?? "",
    to: q.get("to") ?? "",
    sport: q.get("sport") ?? "",
  });
  return NextResponse.json(out.body, { status: out.status });
}
