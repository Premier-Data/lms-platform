import { describe, expect, it } from "vitest";
import { matchFilesToLearners, normalizeForMatch, runQueue, selectVisibleFilled } from "./grade-all";
import { buildMasterGrading } from "./master-grading";
import { evaluateStep } from "./evaluate-step";
import type { AdminStep } from "./admin-data";

const learners = [
  { id: "u1", name: "Anna Nguyen", email: "anna.n@example.com" },
  { id: "u2", name: "Bao Tran", email: "btran@example.com" },
  { id: "u3", name: "Anna Nguyen-Lee", email: "annalee@example.com" },
  { id: "u4", name: "Li", email: "c@example.com" },
];
const f = (name: string) => ({ name });

describe("normalizeForMatch", () => {
  it("ignores case, spaces, underscores, dashes and accents", () => {
    expect(normalizeForMatch("Anna_Nguyen-Lee ")).toBe("annanguyenlee");
    expect(normalizeForMatch("Trần Đức")).toBe("tranduc");
  });
});

describe("matchFilesToLearners", () => {
  it("matches by name or email local part, case-insensitive", () => {
    const r = matchFilesToLearners([f("BAO_TRAN round1.json"), f("btran.json")], learners);
    // both files hit Bao Tran: neither is guessed
    expect(r.matched).toEqual([]);
    expect(r.unmatched.map((u) => u.reason)).toEqual(["duplicate", "duplicate"]);
    const ok = matchFilesToLearners([f("BAO_TRAN round1.json")], learners);
    expect(ok.matched).toEqual([{ file: f("BAO_TRAN round1.json"), learnerId: "u2" }]);
    const byEmail = matchFilesToLearners([f("x-BTRAN-x.json")], learners);
    expect(byEmail.matched[0].learnerId).toBe("u2");
  });

  it("lists a file matching several learners as ambiguous with candidates", () => {
    const r = matchFilesToLearners([f("anna nguyen-lee.json")], learners);
    expect(r.matched).toEqual([]);
    expect(r.unmatched[0].reason).toBe("ambiguous");
    expect(r.unmatched[0].candidateIds.sort()).toEqual(["u1", "u3"]);
  });

  it("lists unmatched files and never matches on keys shorter than 3 characters", () => {
    const r = matchFilesToLearners([f("someone-else.json"), f("li.json")], learners);
    expect(r.matched).toEqual([]);
    expect(r.unmatched.map((u) => u.reason)).toEqual(["none", "none"]);
  });

  it("matches the rest of a batch while listing the problem files", () => {
    const r = matchFilesToLearners([f("bao tran.json"), f("zzz.json"), f("annalee.json")], learners);
    expect(r.matched.map((m) => m.learnerId)).toEqual(["u2", "u3"]);
    expect(r.unmatched.map((u) => u.file.name)).toEqual(["zzz.json"]);
  });
});

describe("runQueue", () => {
  it("continues after a failure and reports counts", async () => {
    const seen: number[] = [];
    const r = await runQueue([1, 2, 3, 4, 5], 2, async (n) => {
      seen.push(n);
      if (n === 2) throw new Error("boom");
    });
    expect(seen.sort()).toEqual([1, 2, 3, 4, 5]);
    expect(r).toEqual({ ok: 4, failed: 1 });
  });

  it("never exceeds the concurrency limit", async () => {
    let active = 0;
    let peak = 0;
    await runQueue([1, 2, 3, 4, 5, 6, 7], 3, async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((res) => setTimeout(res, 5));
      active--;
    });
    expect(peak).toBe(3);
  });

  it("handles an empty list", async () => {
    expect(await runQueue([], 3, async () => {})).toEqual({ ok: 0, failed: 0 });
  });
});

describe("buildMasterGrading", () => {
  const step = (id: string, path_id: string, over: Partial<AdminStep> = {}): AdminStep => ({
    id,
    path_id,
    item_id: `i-${id}`,
    kind: "specific_stats",
    title: `T-${id}`,
    sport_id: "s1",
    round_id: "r1",
    category_id: "c1",
    after_course_position: 0,
    seq: 0,
    pass_mark: null,
    sportName: "Soccer",
    roundName: "Round 1",
    categoryName: "Scoring",
    hasMaster: true,
    ...over,
  });

  it("groups checks by path and attaches each learner's latest status", () => {
    const steps = [step("a", "p1"), step("b", "p1", { hasMaster: false }), step("c", "p2")];
    const ls = new Map([
      ["p1", [{ id: "u1", name: "Anna", email: "a@x" }, { id: "u2", name: "Bao", email: "b@x" }]],
      ["p2", [{ id: "u2", name: "Bao", email: "b@x" }]],
    ]);
    const evals = new Map([
      [
        "a:u1",
        evaluateStep(
          [
            { id: "r1", created_at: "2026-01-01T00:00:00Z", accuracy: 0.5 },
            { id: "r2", created_at: "2026-02-01T00:00:00Z", accuracy: 0.8 },
          ],
          null,
          null
        ),
      ],
      ["a:u2", evaluateStep([], { signed_off_at: "2026-01-01T00:00:00Z", cleared_at: null }, null)],
    ]);
    const out = buildMasterGrading(
      [
        { id: "p1", title: "Path 1" },
        { id: "p2", title: "Path 2" },
        { id: "p3", title: "Empty" },
      ],
      steps,
      ls,
      evals
    );
    expect(out.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(out[0].checks.map((c) => c.stepId)).toEqual(["a", "b"]);
    expect(out[0].checks[1].hasMaster).toBe(false);
    const [u1, u2] = out[0].checks[0].learners;
    expect(u1).toMatchObject({ graded: true, accuracy: 0.8, gradedAt: "2026-02-01T00:00:00Z", attempts: 2 });
    // sign-off alone is not a graded score
    expect(u2).toMatchObject({ graded: false, accuracy: null, gradedAt: null, attempts: 0 });
    expect(out[0].checks[1].learners.every((l) => !l.graded)).toBe(true);
    expect(out[1].checks[0].learners.map((l) => l.id)).toEqual(["u2"]);
  });
});

describe("selectVisibleFilled", () => {
  it("grades only filled slots whose rows are visible", () => {
    const visible = new Set(["s1:u1", "s1:u2", "s2:u1"]);
    const r = selectVisibleFilled(["s1:u1", "s2:u1", "s3:u9", "s1:u7"], visible);
    expect(r.toGrade).toEqual(["s1:u1", "s2:u1"]);
    expect(r.hidden).toEqual(["s3:u9", "s1:u7"]);
  });
  it("ignores visible rows that have no file", () => {
    expect(selectVisibleFilled(["s1:u1"], new Set(["s1:u1", "s1:u2"])).toGrade).toEqual(["s1:u1"]);
  });
  it("returns nothing to grade when everything is hidden", () => {
    const r = selectVisibleFilled(["s1:u1"], new Set());
    expect(r.toGrade).toEqual([]);
    expect(r.hidden).toEqual(["s1:u1"]);
  });
});
