import { describe, expect, it } from "vitest";
import { evaluateStep, isSignedOff } from "./evaluate-step";

const r = (id: string, created_at: string, accuracy: number) => ({
  id,
  created_at,
  accuracy,
});

describe("evaluateStep", () => {
  it("is not started with no results and no sign-off", () => {
    const e = evaluateStep([], null, null);
    expect(e).toMatchObject({
      complete: false,
      status: "not_started",
      attempts: 0,
      current: null,
      signedOff: false,
      meetsPass: true,
    });
  });

  it("is complete once a result exists and uses the latest as current", () => {
    const e = evaluateStep(
      [r("b", "2026-01-02T00:00:00Z", 0.9), r("a", "2026-01-01T00:00:00Z", 0.5)],
      null,
      null
    );
    expect(e.complete).toBe(true);
    expect(e.attempts).toBe(2);
    expect(e.current?.id).toBe("b");
  });

  it("is complete when signed off with no result", () => {
    const e = evaluateStep(
      [],
      { signed_off_at: "2026-01-01T00:00:00Z", cleared_at: null },
      null
    );
    expect(e.complete).toBe(true);
    expect(e.signedOff).toBe(true);
  });

  it("reopens when the sign-off is cleared and there is no result", () => {
    const progress = {
      signed_off_at: "2026-01-01T00:00:00Z",
      cleared_at: "2026-01-02T00:00:00Z",
    };
    expect(isSignedOff(progress)).toBe(false);
    expect(evaluateStep([], progress, null).complete).toBe(false);
  });

  it("counts a sign-off made after a clear", () => {
    expect(
      isSignedOff({
        signed_off_at: "2026-01-03T00:00:00Z",
        cleared_at: "2026-01-02T00:00:00Z",
      })
    ).toBe(true);
  });

  it("reopens when the only result is deleted", () => {
    const e = evaluateStep([r("a", "2026-01-01T00:00:00Z", 0.8)], null, null);
    expect(e.complete).toBe(true);
    expect(evaluateStep([], null, null).complete).toBe(false);
  });

  it("calls meetsPassMark with a percentage and does not gate completion", () => {
    const res = [r("a", "2026-01-01T00:00:00Z", 0.7)];
    expect(evaluateStep(res, null, 80).meetsPass).toBe(false);
    expect(evaluateStep(res, null, 70).meetsPass).toBe(true);
    expect(evaluateStep(res, null, 80).complete).toBe(true);
    expect(evaluateStep(res, null, null).meetsPass).toBe(true);
  });
  it("evaluates the same item in two path steps independently", () => {
    // Results are grouped by path step id, so a result on one step never completes another.
    const byStep = new Map([["stepA", [r("a", "2026-01-01T00:00:00Z", 0.9)]]]);
    const a = evaluateStep(byStep.get("stepA") ?? [], null, null);
    const b = evaluateStep(byStep.get("stepB") ?? [], null, null);
    expect(a.complete).toBe(true);
    expect(b.complete).toBe(false);
    expect(b.status).toBe("not_started");
  });
});
