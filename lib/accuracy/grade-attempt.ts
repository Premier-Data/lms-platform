// One grading entry point for the grade route, regrade and the dispute checks.
import { gradeJsonPair } from "./compare/grade";
import type { ComparisonResult } from "./compare/xml-compare";

export type GradeAttemptInput = {
  masterJson: string;
  learnerJson: string;
  tolerance: number;
  masterFileName: string | null;
  sportKey: string | null;
  /** Empty means all stats. */
  statCodes: readonly string[];
};

export type SummaryColumns = {
  accuracy: number;
  master_total: number;
  analyst_total: number;
  exact: number;
  wrong_stat: number;
  wrong_player: number;
  wrong_team: number;
  missed: number;
  extra: number;
  avg_time_drift: number | null;
  category_breakdown: ComparisonResult["byCategory"];
  team_breakdown: ComparisonResult["byTeam"];
};

/** The accuracy_results summary columns for a comparison result. */
export function summaryColumns(result: ComparisonResult): SummaryColumns {
  const s = result.summary;
  return {
    accuracy: s.accuracy,
    master_total: s.masterTotal,
    analyst_total: s.analystTotal,
    exact: s.exact,
    wrong_stat: s.wrongStat,
    wrong_player: s.wrongPlayer,
    wrong_team: s.wrongTeam,
    missed: s.missed,
    extra: s.extra,
    avg_time_drift: Number.isFinite(s.avgTimeDrift) ? s.avgTimeDrift : null,
    category_breakdown: result.byCategory,
    team_breakdown: result.byTeam,
  };
}

/** Grades one pair. Null when the master has no gradeable events after the scope. */
export function gradeAttempt(
  input: GradeAttemptInput
): { result: ComparisonResult; columns: SummaryColumns } | null {
  const result = gradeJsonPair(input.masterJson, input.learnerJson, {
    tolerance: input.tolerance,
    masterFileName: input.masterFileName,
    sport: input.sportKey,
    statCodeScope: input.statCodes,
  });
  if (!result) return null;
  return { result, columns: summaryColumns(result) };
}
