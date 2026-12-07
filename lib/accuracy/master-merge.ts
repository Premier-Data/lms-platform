// Merges supervisor edits into a stored master report. Pure.
//
// The browser never sends a whole master. It sends the edits made in the scoped view and
// this function applies them to the stored file, so out-of-scope events, marker events and
// the report envelope (allParticipants and any other top-level key) are never lost.
import { instancesFromJson } from "./compare/grade";
import { MAX_UPLOAD_BYTES, parseMasterJson } from "./master-json";
import { isMarkerCode } from "./stat-catalog";

/** Keys a fix may carry. Everything else on the stored event stays as stored. */
export const FIX_KEYS = [
  "statTypeCode",
  "statTypeName",
  "playerName",
  "playerNumber",
  "teamName",
  "relativeTime",
] as const;

export type EventFix = {
  uid: string;
  statTypeCode?: string;
  statTypeName?: string;
  playerName?: string;
  playerNumber?: number | null;
  teamName?: string;
  relativeTime?: number;
};

export type AddedEvent = Record<string, unknown> & {
  uid: string;
  statTypeCode: string;
  statTypeName: string;
  relativeTime: number;
};

export type MasterEdits = {
  fixed: EventFix[];
  removed: string[];
  added: AddedEvent[];
};

export type MergeError = {
  ok: false;
  status: 400 | 413 | 422;
  error:
    | "invalid_master"
    | "invalid_edit"
    | "edit_target_missing"
    | "edit_out_of_scope"
    | "edit_uid_exists"
    | "master_empty"
    | "master_too_large";
  message?: string;
};

export type MergeResult = { ok: true; json: string; changed: boolean } | MergeError;

/** `#12. Name` or a bare `#12`: the number prefix the edit modal builds. */
export const PLAYER_PREFIX = /^#\s*\d+(?:\.\s*|\s*$)/;

const fail = (status: MergeError["status"], error: MergeError["error"], message?: string): MergeError => ({
  ok: false,
  status,
  error,
  message,
});

type Ev = Record<string, unknown>;

const codeOf = (e: Ev) => (typeof e.statTypeCode === "string" ? e.statTypeCode.trim().toLowerCase() : "");

export function applyMasterEdits(
  storedJson: string,
  edits: MasterEdits,
  scopeCodes: readonly string[],
  sportKey: string | null
): MergeResult {
  let root: Record<string, unknown>;
  const text = storedJson.replace(/^\uFEFF/, "");
  try {
    root = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return fail(400, "invalid_master", "The stored master is not valid JSON");
  }
  if (!root || typeof root !== "object" || !Array.isArray(root.allStatistics)) {
    return fail(400, "invalid_master", "The stored master has no allStatistics");
  }
  const before = JSON.stringify(root);
  const events = root.allStatistics as Ev[];
  const scope = new Set(scopeCodes.map((c) => c.trim().toLowerCase()).filter(Boolean));
  const inScope = (code: string) => scope.size === 0 || scope.has(code);
  const editable = (e: Ev) => !isMarkerCode(sportKey, codeOf(e)) && inScope(codeOf(e));
  const byUid = new Map<string, Ev>();
  for (const e of events) if (e && e.uid !== undefined && e.uid !== null) byUid.set(String(e.uid), e);

  // Validate every edit before changing anything, so a failure leaves nothing half applied.
  for (const uid of edits.removed) {
    const e = byUid.get(String(uid));
    if (!e) return fail(422, "edit_target_missing", uid);
    if (!editable(e)) return fail(422, "edit_out_of_scope", uid);
  }
  const seenFix = new Set<string>();
  for (const fix of edits.fixed) {
    const e = byUid.get(String(fix.uid));
    if (!e) return fail(422, "edit_target_missing", fix.uid);
    if (!editable(e)) return fail(422, "edit_out_of_scope", fix.uid);
    if (seenFix.has(String(fix.uid))) return fail(400, "invalid_edit", "duplicate fix");
    seenFix.add(String(fix.uid));
    if (fix.statTypeCode !== undefined) {
      const c = fix.statTypeCode.trim().toLowerCase();
      if (!c || isMarkerCode(sportKey, c) || !inScope(c)) return fail(422, "edit_out_of_scope", fix.uid);
    }
    if (fix.playerName !== undefined && PLAYER_PREFIX.test(fix.playerName)) {
      return fail(400, "invalid_edit", "playerName must not start with a jersey number");
    }
    if (fix.relativeTime !== undefined && !Number.isFinite(fix.relativeTime)) {
      return fail(400, "invalid_edit", "relativeTime must be a number");
    }
    if (fix.playerNumber !== undefined && fix.playerNumber !== null && !Number.isFinite(fix.playerNumber)) {
      return fail(400, "invalid_edit", "playerNumber must be a number or null");
    }
  }
  const addedUids = new Set<string>();
  for (const ev of edits.added) {
    const uid = String(ev.uid ?? "");
    if (!uid) return fail(400, "invalid_edit", "added event has no uid");
    if (byUid.has(uid) || addedUids.has(uid)) return fail(422, "edit_uid_exists", uid);
    addedUids.add(uid);
    const c = typeof ev.statTypeCode === "string" ? ev.statTypeCode.trim().toLowerCase() : "";
    if (!c || isMarkerCode(sportKey, c) || !inScope(c)) return fail(422, "edit_out_of_scope", uid);
    if (typeof ev.playerName === "string" && PLAYER_PREFIX.test(ev.playerName)) {
      return fail(400, "invalid_edit", "playerName must not start with a jersey number");
    }
    if (!Number.isFinite(ev.relativeTime)) return fail(400, "invalid_edit", "relativeTime must be a number");
  }

  const removed = new Set(edits.removed.map(String));
  let next = events.filter((e) => !(e && e.uid !== undefined && removed.has(String(e.uid))));
  for (const fix of edits.fixed) {
    const e = next.find((x) => x && x.uid !== undefined && String(x.uid) === String(fix.uid));
    if (!e) return fail(422, "edit_target_missing", fix.uid);
    for (const key of FIX_KEYS) {
      if (Object.prototype.hasOwnProperty.call(fix, key) && fix[key] !== undefined) e[key] = fix[key];
    }
  }
  next = [...next, ...edits.added];
  root.allStatistics = next;

  // Nothing really changed: keep the stored text byte for byte.
  if (JSON.stringify(root) === before) return { ok: true, json: storedJson, changed: false };

  const pretty = /^\s*\{\s*\n/.test(text);
  const merged = pretty ? JSON.stringify(root, null, 2) : JSON.stringify(root);
  if (Buffer.byteLength(merged, "utf8") > MAX_UPLOAD_BYTES) return fail(413, "master_too_large");
  const parsed = parseMasterJson(merged, sportKey);
  if (!parsed.ok) return fail(400, "invalid_master", parsed.error);
  if (instancesFromJson(merged, { sport: sportKey, codeScope: [...scope] }).length === 0) {
    return fail(400, "master_empty");
  }
  return { ok: true, json: parsed.json, changed: true };
}

/** True when every event of a report has a uid and no uid repeats (String comparison). */
export function isAnchored(reportJson: string | null | undefined): boolean {
  if (!reportJson) return false;
  try {
    const parsed = JSON.parse(reportJson.replace(/^\uFEFF/, "")) as { allStatistics?: { uid?: unknown }[] };
    if (!Array.isArray(parsed.allStatistics)) return false;
    const seen = new Set<string>();
    for (const e of parsed.allStatistics) {
      if (!e || e.uid === undefined || e.uid === null || e.uid === "") return false;
      const k = String(e.uid);
      if (seen.has(k)) return false;
      seen.add(k);
    }
    return true;
  } catch {
    return false;
  }
}
