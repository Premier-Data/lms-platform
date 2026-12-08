import { describe, expect, it } from "vitest";
import { isSectionOpen, parseOpenState, setAllSections, toggleSection } from "./section-state";

describe("section state", () => {
  it("parses stored JSON and ignores junk", () => {
    expect(parseOpenState('{"a":true,"b":false,"c":1}')).toEqual({ a: true, b: false });
    expect(parseOpenState(null)).toEqual({});
    expect(parseOpenState("not json")).toEqual({});
    expect(parseOpenState("[1]")).toEqual({});
  });

  it("uses the default until a choice is saved", () => {
    expect(isSectionOpen({}, "a", true)).toBe(true);
    expect(isSectionOpen({}, "a", false)).toBe(false);
    expect(isSectionOpen({ a: false }, "a", true)).toBe(false);
  });

  it("toggles relative to the default and then to the saved value", () => {
    const closed = toggleSection({}, "a", true);
    expect(closed).toEqual({ a: false });
    expect(toggleSection(closed, "a", true)).toEqual({ a: true });
  });

  it("expands or collapses all listed sections and keeps others", () => {
    const s = setAllSections({ z: true }, ["a", "b"], false);
    expect(s).toEqual({ z: true, a: false, b: false });
    expect(setAllSections(s, ["a", "b"], true)).toEqual({ z: true, a: true, b: true });
  });
});
