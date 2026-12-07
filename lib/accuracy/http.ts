// Small request helpers shared by the accuracy routes.
import { NextResponse } from "next/server";

/** A positive safe integer from a path or query value, else null. */
export function parsePositiveInt(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isSafeInteger(raw) && raw > 0 ? raw : null;
  if (typeof raw !== "string" || !/^[0-9]+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export const bad = (error: string, status = 400, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error, ...extra }, { status });

/** JSON body of a request, or null when it is not valid JSON. Limited to maxBytes UTF-8 bytes. */
export async function readJson(request: Request, maxBytes = 1_000_000): Promise<Record<string, unknown> | null> {
  const text = await request.text().catch(() => null);
  if (text == null || Buffer.byteLength(text, "utf8") > maxBytes) return null;
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
