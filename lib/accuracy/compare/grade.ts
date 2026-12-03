// Server-side grading of one master JSON against one learner JSON.
// Mirrors gradeOverlapScoped in reporting-ui lib/api/accuracyChecks.ts
// (overlap-scoped grading, tolerance default 3) for JSON input only.
// XML is not supported here: parseInstances needs the browser DOMParser.
import {
  canonicaliseTeams,
  compareInstances,
  type ComparisonResult,
  type Instance,
} from "./xml-compare";
import {
  jsonEventsToInstances,
  playerNumberMapFromReport,
} from "./json-adapter";
import { scopeToOverlapPaired } from "./overlap-window";
import { filterInstancesToStats } from "./stat-scope";

export const DEFAULT_TOLERANCE = 3;

export type GradeOptions = {
  /** Seconds. Default 3. */
  tolerance?: number | null;
  /** Master file name, used by the dashboard to derive Home/Away. */
  masterFileName?: string | null;
  /**
   * When given and non-empty, both sides are filtered to these stats before
   * grading. Undefined or empty means no filtering.
   */
  statScope?: readonly string[] | null;
};

/** JSON report text to instances. Anything that is not a JSON report gives []. */
export function instancesFromJson(raw: string | null | undefined): Instance[] {
  if (!raw) return [];
  if (!raw.trimStart().startsWith("{")) return [];
  try {
    const parsed = JSON.parse(raw) as {
      allStatistics?: Parameters<typeof jsonEventsToInstances>[0];
      allParticipants?: {
        playerUid?: number | null;
        playerNumber?: number | null;
      }[];
    };
    if (Array.isArray(parsed.allStatistics)) {
      return jsonEventsToInstances(parsed.allStatistics, {
        playerNumberByUid: playerNumberMapFromReport(parsed),
      });
    }
    return [];
  } catch {
    return [];
  }
}

/**
 * Returns null only when the master has no gradeable events (after the stat
 * scope, if any), as the dashboard does.
 */
export function gradeJsonPair(
  masterJson: string | null | undefined,
  learnerJson: string | null | undefined,
  options: GradeOptions = {}
): ComparisonResult | null {
  let masterRaw = instancesFromJson(masterJson);
  let learnerRaw = instancesFromJson(learnerJson);
  const scope = options.statScope;
  if (scope && scope.length > 0) {
    masterRaw = filterInstancesToStats(masterRaw, scope);
    learnerRaw = filterInstancesToStats(learnerRaw, scope);
  }
  if (masterRaw.length === 0) return null;
  const tol = options.tolerance ?? DEFAULT_TOLERANCE;
  const name = options.masterFileName ?? null;
  const canon = canonicaliseTeams(masterRaw, learnerRaw, tol, name);
  const scoped = scopeToOverlapPaired(canon.master, canon.analyst, tol, name);
  return compareInstances(scoped.master, scoped.analyst, tol, name);
}
