import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/accuracy/auth";
import { linkFixture } from "@/lib/accuracy/fixture-link";

export const dynamic = "force-dynamic";

// GET /api/admin/accuracy/coder/fixture?uid=32797
// Checks a fixture ID against the Coder API and returns its teams, date and competition, so the admin can
// confirm it is the right game. Read-only; the API key stays on the server.
export async function GET(request: Request) {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;
  const raw = (new URL(request.url).searchParams.get("uid") ?? "").trim();
  if (!/^\d{1,10}$/.test(raw) || Number(raw) <= 0 || Number(raw) > 2_147_483_647) {
    return NextResponse.json({ error: "The fixture ID must be a positive whole number." }, { status: 400 });
  }
  const link = await linkFixture(Number(raw));
  if (link.ok) return NextResponse.json({ fixture: link.fixture });
  const status = link.kind === "invalid" ? 400 : link.kind === "not_found" ? 404 : 502;
  return NextResponse.json({ error: link.error, kind: link.kind }, { status });
}
