import { describe, expect, it } from "vitest";
import { NO_FILTERS, attemptsOf, chartPoints, filterHistory, sortHistory, weekOptions } from "./filter-history";
import type { HistoryRow } from "./load-history";

const row = (over: Partial<HistoryRow>): HistoryRow => ({
  check_no: 1, created_at: "2026-05-20T10:00:00Z", accuracy: 0.5, master_total: 10, analyst_total: 10, exact: 5,
  learner_id: "l1", learner_name: "Ann", item_id: "i1", item_title: "Round 1 Passing", kind: "specific_stats",
  category: "specific_stats", sport: "football", sport_name: "Soccer", round_name: "Round 1", template_name: "Passing",
  open_disputes: 0, deleted_at: null, deleted_by: null, learner_location: null, stale: false, ...over,
});

const rows = [
  row({ check_no: 3, created_at: "2026-05-22T10:00:00Z", accuracy: 0.9, learner_id: "l2", learner_name: "Bob", item_id: "i2", item_title: "Golden 1", kind: "golden_accuracy", category: "golden_accuracy", sport: "afl" }),
  row({ check_no: 2, created_at: "2026-05-14T10:00:00Z", accuracy: 0.7 }),
  row({ check_no: 1, created_at: "2026-05-20T10:00:00Z", accuracy: 0.5 }),
];

describe("filterHistory", () => {
  it("filters by category, with none meaning uncategorised", () => {
    const withNone = [...rows, row({ check_no: 4, category: null, kind: "practice" }), row({ check_no: 5, category: "full_game" })];
    expect(filterHistory(withNone, { ...NO_FILTERS, category: "golden_accuracy" }).map((r) => r.check_no)).toEqual([3]);
    expect(filterHistory(withNone, { ...NO_FILTERS, category: "full_game" }).map((r) => r.check_no)).toEqual([5]);
    expect(filterHistory(withNone, { ...NO_FILTERS, category: "none" }).map((r) => r.check_no)).toEqual([4]);
    expect(filterHistory(withNone, NO_FILTERS)).toHaveLength(5);
  });
  it("filters by learner, sport, kind, week and text", () => {
    expect(filterHistory(rows, { ...NO_FILTERS, learner: "l2" }).map((r) => r.check_no)).toEqual([3]);
    expect(filterHistory(rows, { ...NO_FILTERS, sport: "afl" }).map((r) => r.check_no)).toEqual([3]);
    expect(filterHistory(rows, { ...NO_FILTERS, kind: "specific_stats" }).map((r) => r.check_no)).toEqual([2, 1]);
    expect(filterHistory(rows, { ...NO_FILTERS, week: "2026-05-15" }).map((r) => r.check_no)).toEqual([1]);
    expect(filterHistory(rows, { ...NO_FILTERS, search: "golden" }).map((r) => r.check_no)).toEqual([3]);
    expect(filterHistory(rows, NO_FILTERS)).toHaveLength(3);
  });
});

describe("sortHistory", () => {
  it("sorts by score, date, learner and check in both directions", () => {
    expect(sortHistory(rows, "score", "desc").map((r) => r.check_no)).toEqual([3, 2, 1]);
    expect(sortHistory(rows, "date", "asc").map((r) => r.check_no)).toEqual([2, 1, 3]);
    expect(sortHistory(rows, "learner", "asc")[0].learner_name).toBe("Ann");
    expect(sortHistory(rows, "check", "asc")[0].item_title).toBe("Golden 1");
    expect(sortHistory(rows, "checkNo", "desc").map((r) => r.check_no)).toEqual([3, 2, 1]);
    expect(sortHistory(rows, "exactMaster", "asc")[0].check_no).toBe(3);
    expect(sortHistory(rows, "category", "asc")[0].check_no).toBe(3);
  });
});

describe("weeks and chart", () => {
  it("lists Friday week keys newest first", () => {
    expect(weekOptions(rows)).toEqual(["2026-05-22", "2026-05-15", "2026-05-08"]);
  });
  it("plots oldest to newest with accuracy as a percentage", () => {
    const pts = chartPoints(rows, (r) => `#${r.check_no}`);
    expect(pts.map((p) => p.label)).toEqual(["#2", "#1", "#3"]);
    expect(pts.map((p) => p.accuracy)).toEqual([70, 50, 90]);
  });
  it("attemptsOf selects one learner and one check", () => {
    expect(attemptsOf(rows, "l1", "i1").map((r) => r.check_no)).toEqual([2, 1]);
  });
});

