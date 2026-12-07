// Server-only data for the master grading page: every path step (check) grouped
// by path, with each allocated learner's latest grading status. Callers pass a
// service-role client and have already checked the admin role (the /admin layout does).
// Learner and master JSON are never selected.
import type { AdminStep, PathLearner } from "./admin-data";
import type { StepEvaluation } from "./evaluate-step";

export type MasterLearner = PathLearner & {
  graded: boolean;
  /** 0..1 fraction of the latest attempt, or null. */
  accuracy: number | null;
  gradedAt: string | null;
  attempts: number;
  /** Check numbers of every attempt, newest first (links to the comparison page). */
  checkNos: number[];
};

export type MasterCheck = {
  stepId: string;
  pathId: string;
  title: string;
  kind: AdminStep["kind"];
  sportId: string | null;
  sportName: string | null;
  roundId: string | null;
  roundName: string | null;
  categoryName: string | null;
  hasMaster: boolean;
  learners: MasterLearner[];
};

export type MasterPath = { id: string; title: string; checks: MasterCheck[] };

export function buildMasterGrading(
  paths: { id: string; title: string }[],
  steps: AdminStep[],
  learners: Map<string, PathLearner[]>,
  evals: Map<string, StepEvaluation>
): MasterPath[] {
  return paths
    .map((p) => ({
      id: p.id,
      title: p.title,
      checks: steps
        .filter((s) => s.path_id === p.id)
        .map((s): MasterCheck => ({
          stepId: s.id,
          pathId: s.path_id,
          title: s.title,
          kind: s.kind,
          sportId: s.sport_id,
          sportName: s.sportName,
          roundId: s.round_id,
          roundName: s.roundName,
          categoryName: s.categoryName,
          hasMaster: s.hasMaster,
          learners: (learners.get(p.id) ?? []).map((l) => {
            const ev = evals.get(`${s.id}:${l.id}`);
            return {
              ...l,
              graded: !!ev?.current,
              accuracy: ev?.current?.accuracy ?? null,
              gradedAt: ev?.current?.created_at ?? null,
              attempts: ev?.attempts ?? 0,
              checkNos: ev?.checkNos ?? [],
            };
          }),
        })),
    }))
    .filter((p) => p.checks.length > 0);
}
