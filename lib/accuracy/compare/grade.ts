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
import { codeTime } from "./xml-compare";
import { windowSecondsFor } from "./window-lengths";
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

/**
 * Default window length in seconds for SportsCode XML masters (<end> = <start> + 10; 143 of 143
 * events in dashboard check 1063). Per-stat exceptions live in window-lengths.ts. The dashboard
 * grades each stat at codeTime(stat, start, end), so a stat with no fixed offset sits at the
 * window midpoint.
 */
export const XML_WINDOW_SECONDS = 10;
/**
 * Top-level key of a stored master that marks it as "master from SportsCode XML (per-stat windows)".
 * Set by an admin per master. Absent or not true means start = end, as the dashboard grades JSON.
 */
export const XML_WINDOW_KEY = "__lms_xml_window";
/** True when the report text carries the XML window marker. Unparseable text gives false. */
export function hasXmlWindowMarker(raw: string | null | undefined): boolean {
  if (!raw || !raw.trimStart().replace(/^\uFEFF/, "").startsWith("{")) return false;
  try {
    return (JSON.parse(raw.replace(/^\uFEFF/, "")) as Record<string, unknown>)[XML_WINDOW_KEY] === true;
  } catch {
    return false;
  }
}

/**
 * True for the dashboard's "Download JSON" of a loaded timeline (instancesToNativeStatEvents; older
 * downloads have no endRelativeTime): at least one event, and every event has quarter 0, teamUid 0 and
 * playerUid 0. Native TeamTrack feeds have quarter >= 1 and real uids. The signature alone cannot tell
 * an XML-derived download from a JSON master the dashboard grades at start = end (check 1035), so it
 * is used only for a pair, see isDashboardDownloadPair.
 */
export function isDashboardJsonDownload(
  events: readonly { quarter?: number | null; teamUid?: number | null; playerUid?: number | null }[] | null | undefined
): boolean {
  if (!events || events.length === 0) return false;
  return events.every((e) => e.quarter === 0 && e.teamUid === 0 && e.playerUid === 0);
}

function reportEvents(raw: string | null | undefined): { quarter?: number; teamUid?: number; playerUid?: number }[] | null {
  if (!raw || !raw.trimStart().replace(/^\uFEFF/, "").startsWith("{")) return null;
  try {
    const p = JSON.parse(raw.replace(/^\uFEFF/, "")) as { allStatistics?: unknown };
    return Array.isArray(p.allStatistics) ? p.allStatistics : null;
  } catch {
    return null;
  }
}

/**
 * True when BOTH files are dashboard downloads (isDashboardJsonDownload). Such a pair is two SportsCode
 * XMLs exported from the dashboard (LMS check 15 = dashboard check 362), which the dashboard grades with
 * the XML windows, so both get the window. A download graded against a native feed is left alone.
 * Events that carry endRelativeTime (newer downloads) keep their own window, see instancesFromJson.
 */
export function isDashboardDownloadPair(masterRaw: string | null | undefined, learnerRaw: string | null | undefined): boolean {
  return isDashboardJsonDownload(reportEvents(masterRaw)) && isDashboardJsonDownload(reportEvents(learnerRaw));
}

export type InstancesOptions = {
  /**
   * Give every event the XML window start..start + windowSecondsFor(stat, uid), so code times equal the
   * dashboard grading the original XML. Default: the master's XML window marker (XML_WINDOW_KEY), else off.
   * gradeJsonPair and the compare page also turn it on for a dashboard download pair (isDashboardDownloadPair).
   * An event with its own endRelativeTime (a newer dashboard download) keeps that window.
   */
  xmlWindow?: boolean;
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
      const list = jsonEventsToInstances(events, {
        playerNumberByUid: playerNumberMapFromReport(parsed),
        ...(afl
          ? {
              mapStatName: (name: string, code?: string) => aflGradeLabel(code, name),
              mapCategory: (ev: { statTypeCode?: string }) => groupFor(sport, ev.statTypeCode),
            }
          : {}),
      });
      if (!(opts.xmlWindow ?? (parsed as Record<string, unknown>)[XML_WINDOW_KEY] === true)) return list;
      const ownEnd = new Set(
        events
          .filter((e) => typeof e.endRelativeTime === "number" && Number.isFinite(e.endRelativeTime))
          .map((e) => String(e.uid))
      );
      return list
        .map((i) => {
          if (ownEnd.has(i.id)) return i;
          const end = i.start + windowSecondsFor(i.stat, i.id);
          return { ...i, end, mid: codeTime(i.stat, i.start, end) };
        })
        .sort((a, b) => a.mid - b.mid);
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
  const read = {
    sport: options.sport,
    codeScope: options.statCodeScope,
    ...(isDashboardDownloadPair(masterJson, learnerJson) ? { xmlWindow: true } : {}),
  };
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
