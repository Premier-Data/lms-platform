import { describe, it, expect } from "vitest";
import { meetsPassMark } from "./pass";

describe("meetsPassMark", () => {
  it("is true when there is no pass mark", () => {
    expect(meetsPassMark(0, null)).toBe(true);
    expect(meetsPassMark(12.5, undefined)).toBe(true);
  });
  it("compares accuracy to the pass mark when set", () => {
    expect(meetsPassMark(80, 80)).toBe(true);
    expect(meetsPassMark(79.9, 80)).toBe(false);
  });
});
