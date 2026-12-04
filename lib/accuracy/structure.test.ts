import { describe, it, expect } from "vitest";
import {
  cleanInt,
  cleanName,
  cleanStats,
  cleanVideoUrl,
  isStepKind,
  isUuid,
  resolveStepScope,
} from "./structure";

describe("structure helpers", () => {
  it("cleanStats trims, drops blanks and case-insensitive duplicates", () => {
    expect(cleanStats([" Crosses ", "crosses", "", "  ", "Fouls", 3, null])).toEqual(["Crosses", "Fouls"]);
    expect(cleanStats("nope")).toEqual([]);
  });
  it("cleanName", () => {
    expect(cleanName("  Round 1 ")).toBe("Round 1");
    expect(cleanName("   ")).toBeNull();
    expect(cleanName(5)).toBeNull();
  });
  it("cleanVideoUrl accepts http(s) only; empty is null; bad is undefined", () => {
    expect(cleanVideoUrl("https://video.premierdata.com.au/a.mp4")).toBe("https://video.premierdata.com.au/a.mp4");
    expect(cleanVideoUrl("")).toBeNull();
    expect(cleanVideoUrl(undefined)).toBeNull();
    expect(cleanVideoUrl("javascript:alert(1)")).toBeUndefined();
    expect(cleanVideoUrl("not a url")).toBeUndefined();
  });
  it("cleanInt", () => {
    expect(cleanInt("3", -1)).toBe(3);
    expect(cleanInt(-1, -1)).toBe(-1);
    expect(cleanInt(-2, -1)).toBeUndefined();
    expect(cleanInt("1.5", 0)).toBeUndefined();
    expect(cleanInt("", 0)).toBeUndefined();
  });
  it("isUuid / isStepKind", () => {
    expect(isUuid("0b0e6a9a-3f1f-4a6e-9a39-0e6d4f1b2c3d")).toBe(true);
    expect(isUuid("1; drop table")).toBe(false);
    expect(isStepKind("practice")).toBe(true);
    expect(isStepKind("other")).toBe(false);
  });
  it("resolveStepScope", () => {
    expect(resolveStepScope("golden_accuracy", "r", "c", "s", "s")).toEqual({ ok: true, round_id: null, category_id: null });
    expect(resolveStepScope("specific_stats", "r", "c", "s", "s")).toEqual({ ok: true, round_id: "r", category_id: "c" });
    expect(resolveStepScope("specific_stats", null, "c", "s", "s").ok).toBe(false);
    expect(resolveStepScope("specific_stats", "r", "c", "s", "other").ok).toBe(false);
    expect(resolveStepScope("specific_stats", "r", "c", undefined, "s").ok).toBe(false);
    expect(resolveStepScope("specific_stats", "r", "c", "s", null).ok).toBe(false);
  });
});