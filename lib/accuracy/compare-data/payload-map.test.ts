import { describe, expect, it } from "vitest";
import { payloadCategory, payloadSport } from "./payload-map";

describe("payload mapping", () => {
  it("maps the sport keys the copied pages test for", () => {
    expect(payloadSport("aussie_rules")).toBe("afl");
    expect(payloadSport("soccer")).toBe("football");
    expect(payloadSport("rugby")).toBeNull();
    expect(payloadSport(null)).toBeNull();
  });
  it("maps item kinds to dashboard categories", () => {
    expect(payloadCategory("specific_stats")).toBe("specific_stats");
    expect(payloadCategory("golden_accuracy")).toBe("golden_accuracy");
    expect(payloadCategory("practice")).toBeNull();
  });
});