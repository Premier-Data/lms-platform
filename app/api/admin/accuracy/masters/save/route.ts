import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/accuracy/auth";
import { defaultNotifier } from "@/lib/accuracy/disputes/notify";
import { readJson } from "@/lib/accuracy/http";
import { handleMasterSave } from "@/lib/accuracy/masters-handlers";

// POST /api/admin/accuracy/masters/save  (admin or super_admin)
// Merges the supervisor's edits into the stored master as a new version, regrades the attempt that
// is being viewed and optionally accepts a dispute. The browser never sends a whole master.
export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;
  const body = await readJson(request, 1_000_000);
  if (!body) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  const r = await handleMasterSave({ admin: createAdminClient(), viewer: auth.viewer, notify: defaultNotifier }, body);
  return NextResponse.json(r.body, { status: r.status });
}
