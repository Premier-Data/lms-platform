// Adds the stat types of an old master to the current master of a check. Pure.
//
// The current master wins: its events are never changed or dropped. Events of the chosen stat types are
// copied from the old master. By default only the types the current master is missing are chosen.
// Times are never shifted unless the caller passes an offset, and a likely offset is only reported.
import { extractStats, MAX_UPLOAD_BYTES, parseMasterJson, type FoundStat } from "./master-json";
import { isIgnoredEventCode } from "./ignored-events";
import { isMarkerCode } from "./stat-catalog";

/** Events that are not graded stats. They are never copied from the old master. */
export const NOISE_CODES: ReadonlySet<string> = new Set(["substitute", "starthalf", "endhalf", "startaudit", "pauseaudit"]);
/** The same event (code, team, player) within this many seconds counts as a duplicate. */
export const DUPLICATE_SECONDS = 1;
/** Timing is compared only when this many events of shared stat types could be paired. */
export const MIN_TIMING_PAIRS = 3;
/** A median difference of at least this many seconds is reported as a timing mismatch. */
export const TIMING_TOLERANCE_SECONDS = 1;
const PAIR_WINDOW_SECONDS = 60;

type Ev = Record<string, unknown>;
type Root = Record<string, unknown> & { allStatistics: Ev[] };

export type MergeType = FoundStat & { inCurrent: boolean; currentCount: number; selected: boolean };
export type TimingReport = {
  /** Event pairs of shared stat types that were compared. */
  pairs: number;
  /** Median of (current time - old time) in seconds, or null when there were too few pairs. */
  medianOffset: number | null;
  /** Share of pairs within 1 s of the median (0..1). */
  agreement: number | null;
  /** True when the median differs from 0 by the tolerance or more. */
  mismatch: boolean;
  /** Whole-second offset to add to old times so they match the current master; null when unknown. */
  suggestedOffset: number | null;
};
export type MergeFail = { ok: false; error: string };
export type MergePlan = {
  ok: true;
  types: MergeType[];
  selected: string[];
  timing: TimingReport;
  /** The offset applied to the added events (0 when none was chosen). */
  offset: number;
  /** True when timing differs and the admin has not yet chosen an offset: saving is refused. */
  needsOffset: boolean;
  added: { code: string; name: string; count: number }[];
  skippedDuplicates: number;
  totalBefore: number;
  totalAfter: number;
  /** The merged master text. Save only after the admin confirms. */
  json: string;
};

const codeOf = (e: Ev) => (typeof e.statTypeCode === "string" ? e.statTypeCode.trim().toLowerCase() : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function readRoot(text: string): Root | null {
  try {
    const root = JSON.parse(text.replace(/^\uFEFF/, "")) as Root;
    return root && typeof root === "object" && !Array.isArray(root) && Array.isArray(root.allStatistics) ? root : null;
  } catch {
    return null;
  }
}

const teamKey = (e: Ev) => {
  const n = typeof e.teamName === "string" ? e.teamName.trim().toLowerCase() : "";
  return n || (num(e.teamUid) ? `uid:${e.teamUid}` : "");
};
const playerKey = (e: Ev) => {
  const n = typeof e.playerName === "string" ? e.playerName.trim().toLowerCase() : "";
  if (n) return `${n}|${num(e.playerNumber) ?? ""}`;
  return num(e.playerUid) ? `uid:${e.playerUid}` : "";
};
const sameWho = (a: Ev, b: Ev) => {
  const ta = teamKey(a);
  const tb = teamKey(b);
  if (ta && tb && ta !== tb) return false;
  const pa = playerKey(a);
  const pb = playerKey(b);
  return !(pa && pb && pa !== pb);
};

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Compares the times of events of stat types both masters have. Nothing is changed. */
export function detectTiming(current: Ev[], old: Ev[], sharedCodes: ReadonlySet<string>): TimingReport {
  const byCode = new Map<string, Ev[]>();
  for (const e of current) {
    const c = codeOf(e);
    if (sharedCodes.has(c) && num(e.relativeTime) !== null) byCode.set(c, [...(byCode.get(c) ?? []), e]);
  }
  const diffs: number[] = [];
  for (const o of old) {
    const c = codeOf(o);
    const t = num(o.relativeTime);
    if (!sharedCodes.has(c) || t === null) continue;
    let best: number | null = null;
    for (const e of byCode.get(c) ?? []) {
      if (!sameWho(o, e)) continue;
      const d = (e.relativeTime as number) - t;
      if (Math.abs(d) <= PAIR_WINDOW_SECONDS && (best === null || Math.abs(d) < Math.abs(best))) best = d;
    }
    if (best !== null) diffs.push(best);
  }
  if (diffs.length < MIN_TIMING_PAIRS) {
    return { pairs: diffs.length, medianOffset: null, agreement: null, mismatch: false, suggestedOffset: null };
  }
  const med = median(diffs);
  const agreement = diffs.filter((d) => Math.abs(d - med) <= 1).length / diffs.length;
  const mismatch = Math.abs(med) >= TIMING_TOLERANCE_SECONDS;
  return { pairs: diffs.length, medianOffset: med, agreement, mismatch, suggestedOffset: Math.round(med) };
}

export type PlanOptions = {
  sportKey: string | null;
  /** Stat codes to add. Default: the types the current master is missing. */
  selected?: readonly string[];
  /** Seconds added to the times of the added events. Left out means "not chosen" (0 is used). */
  offset?: number;
};

/** Plans the merge of the old master into the current one. Writes nothing. */
export function planStatMerge(currentJson: string, oldJson: string, opts: PlanOptions): MergePlan | MergeFail {
  const cur = readRoot(currentJson);
  if (!cur) return { ok: false, error: "The current master has no allStatistics" };
  const old = readRoot(oldJson);
  if (!old) return { ok: false, error: "The old master is not a JSON report with allStatistics" };
  const sport = opts.sportKey;
  if (opts.offset !== undefined && !Number.isFinite(opts.offset)) return { ok: false, error: "The offset must be a number" };

  const gradable = (e: Ev) => !!codeOf(e) && !NOISE_CODES.has(codeOf(e)) && !isIgnoredEventCode(codeOf(e)) && !isMarkerCode(sport, codeOf(e));
  const curCounts = new Map<string, number>();
  for (const e of cur.allStatistics) if (gradable(e)) curCounts.set(codeOf(e), (curCounts.get(codeOf(e)) ?? 0) + 1);

  const found = extractStats(oldJson, sport).filter((s) => !NOISE_CODES.has(s.code.trim().toLowerCase()) && !isIgnoredEventCode(s.code));
  if (found.length === 0) return { ok: false, error: "The old master has no stat events to add" };
  const missing = found.filter((s) => !curCounts.has(s.code.trim().toLowerCase())).map((s) => s.code.trim().toLowerCase());
  const known = new Set(found.map((s) => s.code.trim().toLowerCase()));
  const selected = (opts.selected ? opts.selected.map((c) => c.trim().toLowerCase()) : missing).filter((c) => known.has(c));
  const selectedSet = new Set(selected);

  const types: MergeType[] = found.map((s) => {
    const k = s.code.trim().toLowerCase();
    return { ...s, inCurrent: curCounts.has(k), currentCount: curCounts.get(k) ?? 0, selected: selectedSet.has(k) };
  });

  const shared = new Set(types.filter((t) => t.inCurrent).map((t) => t.code.trim().toLowerCase()));
  const timing = detectTiming(cur.allStatistics.filter(gradable), old.allStatistics.filter(gradable), shared);
  const needsOffset = timing.mismatch && opts.offset === undefined;
  const offset = opts.offset ?? 0;

  const usedUids = new Set(cur.allStatistics.map((e) => String(e?.uid)));
  const addedEvents: Ev[] = [];
  const perCode = new Map<string, number>();
  let skippedDuplicates = 0;
  for (const o of old.allStatistics) {
    if (!o || !gradable(o) || !selectedSet.has(codeOf(o))) continue;
    const c = codeOf(o);
    const t = num(o.relativeTime);
    const shifted: Ev = { ...o };
    if (offset !== 0) {
      if (t !== null) shifted.relativeTime = Math.max(0, t + offset);
      const end = num(o.endRelativeTime);
      if (end !== null) shifted.endRelativeTime = Math.max(0, end + offset);
    }
    // Same stat type in both masters: the current master wins, so a near-identical event is dropped.
    if (curCounts.has(c)) {
      const st = num(shifted.relativeTime);
      const dup = cur.allStatistics.some(
        (e) =>
          gradable(e) &&
          codeOf(e) === c &&
          sameWho(e, shifted) &&
          st !== null &&
          num(e.relativeTime) !== null &&
          Math.abs((e.relativeTime as number) - st) <= DUPLICATE_SECONDS
      );
      if (dup) {
        skippedDuplicates += 1;
        continue;
      }
    }
    if (shifted.uid !== undefined && usedUids.has(String(shifted.uid))) shifted.uid = `old-${String(shifted.uid)}`;
    let uid = String(shifted.uid);
    for (let n = 2; shifted.uid === undefined || usedUids.has(uid); n += 1) {
      shifted.uid = `old-${String(o.uid ?? "x")}-${n}`;
      uid = String(shifted.uid);
    }
    usedUids.add(uid);
    addedEvents.push(shifted);
    perCode.set(c, (perCode.get(c) ?? 0) + 1);
  }

  // Keep the current master's envelope and marker. Only add participants it does not have.
  const next: Root = { ...cur, allStatistics: [...cur.allStatistics, ...addedEvents] };
  const parts = (r: Root) => (Array.isArray(r.allParticipants) ? (r.allParticipants as Ev[]) : null);
  const curParts = parts(cur);
  const oldParts = parts(old);
  if (addedEvents.length > 0 && oldParts) {
    const have = new Set((curParts ?? []).map((p) => String(p?.playerUid)));
    const extra = oldParts.filter((p) => p && p.playerUid !== undefined && !have.has(String(p.playerUid)));
    if (extra.length > 0) next.allParticipants = [...(curParts ?? []), ...extra];
  }

  const text = currentJson.replace(/^\uFEFF/, "");
  const merged = /^\s*\{\s*\n/.test(text) ? JSON.stringify(next, null, 2) : JSON.stringify(next);
  if (Buffer.byteLength(merged, "utf8") > MAX_UPLOAD_BYTES) return { ok: false, error: "The merged master is larger than 4 MB" };
  const parsed = parseMasterJson(merged, sport);
  if (!parsed.ok) return { ok: false, error: parsed.error };

  return {
    ok: true,
    types,
    selected,
    timing,
    offset,
    needsOffset,
    added: [...perCode.entries()].map(([code, count]) => ({
      code,
      name: types.find((t) => t.code.trim().toLowerCase() === code)?.name ?? code,
      count,
    })),
    skippedDuplicates,
    totalBefore: cur.allStatistics.length,
    totalAfter: next.allStatistics.length,
    json: parsed.json,
  };
}
