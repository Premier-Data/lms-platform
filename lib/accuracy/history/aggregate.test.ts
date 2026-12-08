import { describe, expect, it } from "vitest";
import { NO_LOCATION, analystSummaries, locationSummaries, overallAverage } from "./aggregate";
import { savedChecksCsv } from "./export-csv";
import type { HistoryRow } from "./load-history";

const row = (over: Partial<HistoryRow>): HistoryRow => ({
  check_no: 1, created_at: "2026-05-20T10:00:00Z", accuracy: 0.5, master_total: 10, analyst_total: 10, exact: 5,
  learner_id: "l1", learner_name: "Ann", item_id: "i1", item_title: "Round 1", kind: "specific_stats",
  category: "specific_stats", sport: "football", sport_name: "Soccer", round_name: null, template_name: null,
  open_disputes: 0, deleted_at: null, deleted_by: null, learner_location: null, stale: false, ...over,
});

describe("overallAverage", () => {
  it("is the plain mean of the stored values, null when empty", () => {
    expect(overallAverage([])).toBeNull();
    expect(overallAverage([row({ accuracy: 1 }), row({ accuracy: 0.5 }), row({ accuracy: 0 })])).toBeCloseTo(0.5);
  });
});

describe("summaries", () => {
  const rows = [
    row({ check_no: 3, accuracy: 0.9, learner_id: "l2", learner_name: "Bob", learner_location: "Hanoi", created_at: "2026-05-22T10:00:00Z" }),
    row({ check_no: 2, accuracy: 0.7, created_at: "2026-05-14T10:00:00Z" }),
    row({ check_no: 1, accuracy: 0.5, created_at: "2026-05-20T10:00:00Z" }),
  ];
  it("groups by learner with count, average and latest date", () => {
    expect(analystSummaries(rows)).toEqual([
      { key: "l2", name: "Bob", checks: 1, average: 0.9, latest: "2026-05-22T10:00:00Z" },
      { key: "l1", name: "Ann", checks: 2, average: expect.closeTo(0.6), latest: "2026-05-20T10:00:00Z" },
    ]);
  });
  it("groups by location with a No location bucket", () => {
    expect(locationSummaries(rows).map((s) => [s.name, s.checks])).toEqual([["Hanoi", 1], [NO_LOCATION, 2]]);
  });
});

describe("savedChecksCsv", () => {
  it("writes the header and quoted cells, percent to one decimal", () => {
    const csv = savedChecksCsv([row({ check_no: 7, item_title: 'A "big" game', accuracy: 0.97222, exact: 61, master_total: 70, open_disputes: 2 })]).split("\r\n");
    expect(csv[0]).toBe('"Check #","Date","Match","Analyst","Category","Overall %","Exact","Master total","Open disputes"');
    expect(csv[1]).toContain('"7"');
    expect(csv[1]).toContain('"A ""big"" game"');
    expect(csv[1]).toContain('"97.2","61","70","2"');
  });
});
