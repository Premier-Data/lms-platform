import { describe, expect, it } from "vitest";
import { planBulk } from "./bulk";

const templates = [
  { id: "a", name: "Passing" },
  { id: "b", name: "Offensive" },
];

describe("planBulk", () => {
  it("plans one item per template and skips those already in the round", () => {
    const plan = planBulk({
      kind: "specific_stats",
      roundName: "Round 1",
      roundId: "r1",
      templates,
      existing: [
        { title: "x", round_id: "r1", category_id: "a" },
        { title: "y", round_id: "r2", category_id: "b" },
      ],
    });
    expect(plan.skipped).toEqual(["Round 1 - Passing"]);
    expect(plan.create).toEqual([{ title: "Round 1 - Offensive", category_id: "b", round_id: "r1" }]);
  });

  it("plans a single item for golden and practice", () => {
    const golden = planBulk({ kind: "golden_accuracy", roundName: "Round 1", roundId: "r1", templates, existing: [] });
    expect(golden.create).toEqual([{ title: "Round 1 - Golden game", category_id: null, round_id: null }]);
    const again = planBulk({
      kind: "practice",
      roundName: "Round 1",
      roundId: "r1",
      templates,
      existing: [{ title: "round 1 - practice game", round_id: null, category_id: null }],
    });
    expect(again.create).toEqual([]);
    expect(again.skipped).toEqual(["Round 1 - Practice game"]);
  });
});
