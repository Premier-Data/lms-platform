// Pure helpers for the master grading page: filename-to-learner matching and a
// small concurrency queue. No React, no network.

export type MatchLearner = { id: string; name: string; email: string };

/** Lowercase, drop accents, keep only letters and digits (spaces, _ and - vanish). */
export function normalizeForMatch(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/g, "d")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function fileBase(name: string): string {
  return name.replace(/\.[^./\\]+$/, "");
}

const MIN_KEY = 3;

/** Normalized keys that identify a learner inside a filename: full name and email local part. */
export function learnerKeys(l: MatchLearner): string[] {
  const keys = [normalizeForMatch(l.name), normalizeForMatch(l.email.split("@")[0] ?? "")];
  return [...new Set(keys.filter((k) => k.length >= MIN_KEY))];
}

export type Unmatched<F> = {
  file: F;
  /** none: no learner matched. ambiguous: several did. duplicate: another file in the drop matched the same learner. */
  reason: "none" | "ambiguous" | "duplicate";
  candidateIds: string[];
};

export type MatchResult<F> = {
  matched: { file: F; learnerId: string }[];
  unmatched: Unmatched<F>[];
};

/**
 * Match each file to a learner when the filename contains the learner's name or
 * email local part. A file that matches no learner, several learners, or the
 * same learner as another file is returned for manual assignment, never guessed.
 */
export function matchFilesToLearners<F extends { name: string }>(
  files: readonly F[],
  learners: readonly MatchLearner[]
): MatchResult<F> {
  const keyed = learners.map((l) => ({ id: l.id, keys: learnerKeys(l) }));
  const hits = files.map((file) => {
    const base = normalizeForMatch(fileBase(file.name));
    const ids = keyed
      .filter((l) => l.keys.some((k) => base.includes(k)))
      .map((l) => l.id);
    return { file, ids };
  });
  const claimed = new Map<string, number>();
  for (const h of hits) {
    if (h.ids.length === 1) claimed.set(h.ids[0], (claimed.get(h.ids[0]) ?? 0) + 1);
  }
  const matched: MatchResult<F>["matched"] = [];
  const unmatched: Unmatched<F>[] = [];
  for (const { file, ids } of hits) {
    if (ids.length === 0) unmatched.push({ file, reason: "none", candidateIds: [] });
    else if (ids.length > 1) unmatched.push({ file, reason: "ambiguous", candidateIds: ids });
    else if ((claimed.get(ids[0]) ?? 0) > 1) {
      unmatched.push({ file, reason: "duplicate", candidateIds: ids });
    } else matched.push({ file, learnerId: ids[0] });
  }
  return { matched, unmatched };
}

/**
 * Run `worker` over `items` with at most `concurrency` in flight. A worker that
 * throws counts as failed; the remaining items still run.
 */
export async function runQueue<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<{ ok: number; failed: number }> {
  let next = 0;
  let ok = 0;
  let failed = 0;
  async function lane() {
    while (next < items.length) {
      const item = items[next++];
      try {
        await worker(item);
        ok++;
      } catch {
        failed++;
      }
    }
  }
  const lanes = Math.max(1, Math.min(Math.floor(concurrency) || 1, items.length));
  await Promise.all(Array.from({ length: lanes }, lane));
  return { ok, failed };
}

/**
 * Split filled slot keys into those whose row is currently visible (to grade)
 * and those hidden by the active filters (kept, not sent).
 */
export function selectVisibleFilled(
  filledKeys: readonly string[],
  visibleKeys: ReadonlySet<string>
): { toGrade: string[]; hidden: string[] } {
  const toGrade: string[] = [];
  const hidden: string[] = [];
  for (const k of filledKeys) (visibleKeys.has(k) ? toGrade : hidden).push(k);
  return { toGrade, hidden };
}
