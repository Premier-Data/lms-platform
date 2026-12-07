// Pure status of one accuracy step for one learner.
// Complete when at least one graded result exists or an admin has signed the
// step off (and not cleared it since). The current score is the latest result.
import { meetsPassMark } from "./pass";

export type StepResult = {
  id: string;
  created_at: string;
  /** 0..1 fraction, as stored by the grading code. */
  accuracy: number;
  /** Public check number (migration 010), when the loader selected it. */
  check_no?: number | null;
};

export type StepProgress = {
  signed_off_at: string | null;
  cleared_at: string | null;
} | null;

export type StepEvaluation = {
  complete: boolean;
  status: "not_started" | "completed";
  attempts: number;
  /** Latest result, or null when there is none. */
  current: StepResult | null;
  signedOff: boolean;
  /** Always true when passMark is null (no thresholds yet). */
  meetsPass: boolean;
  /** Check numbers of every attempt, newest first. Set by the admin loader only. */
  checkNos?: number[];
};

function time(value: string): number {
  const t = Date.parse(value);
  return Number.isNaN(t) ? 0 : t;
}

export function isSignedOff(progress: StepProgress | undefined): boolean {
  if (!progress?.signed_off_at) return false;
  if (!progress.cleared_at) return true;
  return time(progress.signed_off_at) > time(progress.cleared_at);
}

export function evaluateStep(
  results: readonly StepResult[],
  progress: StepProgress | undefined,
  passMark: number | null | undefined
): StepEvaluation {
  let current: StepResult | null = null;
  for (const r of results) {
    if (!current || time(r.created_at) >= time(current.created_at)) current = r;
  }
  const signedOff = isSignedOff(progress);
  const complete = current !== null || signedOff;
  return {
    complete,
    status: complete ? "completed" : "not_started",
    attempts: results.length,
    current,
    signedOff,
    // pass_mark is an integer percentage; accuracy is stored as a fraction.
    meetsPass: current ? meetsPassMark(current.accuracy * 100, passMark) : true,
  };
}
