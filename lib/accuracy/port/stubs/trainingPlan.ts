// Stub of the dashboard trainingPlan module: only what the ported code reads.
// The training plan itself is not part of this feature.
import { btOr } from "../i18n-bridge";
import type { ErrorType } from "./trainingPlanDrills";

export type { ErrorType } from "./trainingPlanDrills";

export const ERROR_TYPE_LABEL: Record<ErrorType, string> = {
  get missed() {
    return btOr("shim.err_missed", "Missed");
  },
  get extra() {
    return btOr("shim.err_extra", "Extra");
  },
  get wrong_player() {
    return btOr("shim.err_wrong_player", "Wrong player");
  },
  get wrong_stat() {
    return btOr("shim.err_wrong_stat", "Wrong stat");
  },
  get wrong_team() {
    return btOr("shim.err_wrong_team", "Wrong team");
  },
};

/** Shape copied from the dashboard interface. */
export interface PlanInstance {
  key: string;
  type: ErrorType;
  stat: string;
  codedStat: string | null;
  category: string;
  timeSeconds: number;
  startSeconds: number;
  timeLabel: string;
  expected: { team: string; player: string } | null;
  coded: { team: string; player: string } | null;
  alsoWrongPlayer: boolean;
  alsoWrongTeam: boolean;
  timeDelta: number | null;
  dispute: { state: "none" | "open" | "denied"; reason: string | null };
  videoLink: string | null;
  reviewLink: string | null;
}
