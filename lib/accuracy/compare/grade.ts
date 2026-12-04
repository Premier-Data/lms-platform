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
import { isAflSport } from "../sports";
import { aflGradeLabel, groupFor, isMarkerCode } from "../stat-catalog";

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
  /**
   * Sport key. When set, that sport's marker events are dropped, and Aussie
   * Rules events are labelled with the Aussie Rules names.
   */
  sport?: string | null;
  /**
   * Stat codes (statTypeCode, case-insensitive) from a category template. When
   * non-empty, only events with these codes are graded, on both sides.
   */
  statCodeScope?: readonly string[] | null;
};

export type InstancesOptions = {
  sport?: string | null;
  codeScope?: readonly string[] | null;
};

/** JSON report text to instances. Anything that is not a JSON report gives []. */
export function instancesFromJson(
  raw: string | null | undefined,
  opts: InstancesOptions = {}
): Instance[] {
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
      const sport = opts.sport ?? null;
      const codes = new Set(
        (opts.codeScope ?? []).map((c) => c.trim().toLowerCase()).filter((c) => c)
      );
      let events = parsed.allStatistics;
      if (sport || codes.size > 0) {
        events = events.filter((e) => {
          const code = e.statTypeCode ?? "";
          if (sport && isMarkerCode(sport, code)) return false;
          return codes.size === 0 || codes.has(code.trim().toLowerCase());
        });
      }
      const afl = isAflSport(sport);
      return jsonEventsToInstances(events, {
        playerNumberByUid: playerNumberMapFromReport(parsed),
        ...(afl
          ? {
              mapStatName: (name: string, code?: string) => aflGradeLabel(code, name),
              mapCategory: (ev: { statTypeCode?: string }) => groupFor(sport, ev.statTypeCode),
            }
          : {}),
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
  const read = { sport: options.sport, codeScope: options.statCodeScope };
  let masterRaw = instancesFromJson(masterJson, read);
  let learnerRaw = instancesFromJson(learnerJson, read);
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
