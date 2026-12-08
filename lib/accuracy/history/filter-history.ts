// Client-side filters, sorting and chart points for the history page. Pure.
// The loader returns at most 500 rows, so these run over that bounded list.
import { fridayWeekKey } from "./dashboard-helpers";
import type { HistoryRow } from "./load-history";

export type SportFilter = "all" | "afl" | "football";
export type KindFilter = "all" | "specific_stats" | "golden_accuracy" | "practice";
export type CategoryFilter = "all" | "full_game" | "specific_stats" | "golden_accuracy" | "none";
export type SortKey =
  | "date"
  | "score"
  | "learner"
  | "check"
  | "checkNo"
  | "match"
  | "analyst"
  | "category"
  | "ovr"
  | "exactMaster"
  | "disputes";

export type HistoryFilters = {
  learner: string;
  sport: SportFilter;
  /** Friday week key, or "all". */
  week: string;
  kind: KindFilter;
  search: string;
  /** "none" keeps only checks without a category. */
  category: CategoryFilter;
};

export const NO_FILTERS: HistoryFilters = { learner: "all", sport: "all", week: "all", kind: "all", search: "", category: "all" };

export function filterHistory(rows: HistoryRow[], f: HistoryFilters): HistoryRow[] {
  const q = f.search.trim().toLowerCase();
  return rows.filter((r) => {
    if (f.learner !== "all" && r.learner_id !== f.learner) return false;
    if (f.sport !== "all" && r.sport !== f.sport) return false;
    if (f.kind !== "all" && r.kind !== f.kind) return false;
    if (f.category === "none" ? r.category != null : f.category !== "all" && r.category !== f.category) return false;
    if (f.week !== "all" && fridayWeekKey(r.created_at) !== f.week) return false;
    if (q && !`${r.item_title} ${r.round_name ?? ""} ${r.template_name ?? ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

export function sortHistory(rows: HistoryRow[], key: SortKey, dir: "asc" | "desc"): HistoryRow[] {
  const sign = dir === "asc" ? 1 : -1;
  const val = (r: HistoryRow): string | number => {
    switch (key) {
      case "date":
        return Date.parse(r.created_at);
      case "score":
        return r.accuracy;
      case "learner":
        return r.learner_name.toLowerCase();
      case "check":
      case "match":
        return r.item_title.toLowerCase();
      case "checkNo":
        return r.check_no;
      case "analyst":
        return r.learner_name.toLowerCase();
      case "category":
        return r.category ?? "";
      case "ovr":
        return r.accuracy;
      case "exactMaster":
        return r.master_total > 0 ? r.exact / r.master_total : -1;
      case "disputes":
        return r.open_disputes;
    }
  };
  return [...rows].sort((a, b) => {
    const x = val(a);
    const y = val(b);
    const c = x < y ? -1 : x > y ? 1 : 0;
    return c !== 0 ? sign * c : b.check_no - a.check_no;
  });
}

/** Friday-week keys present in the rows, newest first. */
export function weekOptions(rows: HistoryRow[]): string[] {
  return [...new Set(rows.map((r) => fridayWeekKey(r.created_at)))].sort().reverse();
}

export type ChartPoint = { idx: number; label: string; accuracy: number };

/**
 * Points for the trend chart, oldest to newest, accuracy as 0 to 100. With a single learner and a
 * single check selected it plots that learner's attempts for the check. Otherwise it plots the
 * filtered list.
 */
export function chartPoints(rows: HistoryRow[], label: (r: HistoryRow) => string): ChartPoint[] {
  return [...rows]
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.check_no - b.check_no)
    .map((r, i) => ({ idx: i, label: label(r), accuracy: Math.round(r.accuracy * 1000) / 10 }));
}

/** Rows of one learner on one check (item), for the single-selection chart. */
export function attemptsOf(rows: HistoryRow[], learnerId: string, itemId: string): HistoryRow[] {
  return rows.filter((r) => r.learner_id === learnerId && r.item_id === itemId);
}

