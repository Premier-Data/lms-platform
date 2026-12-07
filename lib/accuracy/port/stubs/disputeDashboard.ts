// Stub of the dashboard disputeDashboard module: the check group type, labels and mapping that
// the ported check-type filter reads. Copied values, checked by a snippet drift test.
import { btOr } from "../i18n-bridge";

export type CheckGroup = "all" | "specific" | "full" | "golden" | "other";

export const CHECK_GROUP_LABELS: Record<CheckGroup, string> = {
  get all() {
    return btOr("shim.group_all", "All");
  },
  get specific() {
    return btOr("shim.group_specific", "Specific check");
  },
  get full() {
    return btOr("shim.group_full", "Full game");
  },
  get golden() {
    return btOr("shim.group_golden", "Golden");
  },
  get other() {
    return btOr("shim.group_other", "Other");
  },
};

/** accuracy_checks.category to the dashboard group. Null or unknown gives "other". */
export function groupOfCategory(category: string | null | undefined): Exclude<CheckGroup, "all"> {
  switch (category) {
    case "specific_stats":
      return "specific";
    case "full_game":
      return "full";
    case "golden_accuracy":
      return "golden";
    default:
      return "other";
  }
}
