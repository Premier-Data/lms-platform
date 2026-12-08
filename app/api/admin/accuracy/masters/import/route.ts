import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/accuracy/auth";
import { bad, readJson } from "@/lib/accuracy/http";
import { handleMasterImport } from "@/lib/accuracy/master-import-handler";
import { MAX_ROWS_PER_REQUEST, type RowInput } from "@/lib/accuracy/master-import";
export const dynamic = "force-dynamic";
// POST /api/admin/accuracy/masters/import  (admin or super_admin)
//   JSON: { mode: "check" | "save", rows: [{ itemId, fileName, text, confirmReplace?, xmlWindow? }] }
// Each row is the master JSON the admin chose for one check. "check" writes nothing. "save" writes
// every valid row; a row that already has a master is written only when confirmReplace is true.
// A bad row is reported in the response (status "invalid" or "failed"), not as an HTTP error.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("response" in auth) return auth.response;
  const body = await readJson(request, 4_600_000);
  const raw = body?.rows;
  if (!body || (body.mode !== "check" && body.mode !== "save") || !Array.isArray(raw)) return bad("Invalid body");
  if (raw.length === 0 || raw.length > MAX_ROWS_PER_REQUEST) return bad("Invalid body");
  const rows: RowInput[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    if (!r || typeof r.itemId !== "string" || !UUID.test(r.itemId) || typeof r.text !== "string") {
      return bad("Invalid body");
    }
    rows.push({
      itemId: r.itemId,
      fileName: typeof r.fileName === "string" ? r.fileName.slice(0, 200) : "",
      text: r.text,
      confirmReplace: r.confirmReplace === true,
      ...(typeof r.xmlWindow === "boolean" ? { xmlWindow: r.xmlWindow } : {}),
    });
  }
  const result = await handleMasterImport(
    { admin: createAdminClient(), userId: auth.viewer.userId },
    { mode: body.mode, rows }
  );
  return NextResponse.json(result);
}
