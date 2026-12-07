import { describe, expect, it } from "vitest";
import { planRow } from "./master-import";
describe("planRow", () => {
  it("writes a check that has no master", () => {
    expect(planRow({ currentFile: null, confirmReplace: false })).toEqual({ status: "valid", write: true });
  });
  it("holds back a check that has a master until replace is confirmed", () => {
    expect(planRow({ currentFile: "old.json", confirmReplace: false })).toEqual({ status: "will_replace", write: false });
    expect(planRow({ currentFile: "old.json", confirmReplace: true })).toEqual({ status: "will_replace", write: true });
  });
});
