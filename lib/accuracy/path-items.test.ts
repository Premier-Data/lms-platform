import { describe, expect, it } from "vitest";
import { buildPathItems } from "./path-items";

const course = (id: string, position: number, status?: string) => ({
  course_id: id,
  position,
  status,
});
const step = (
  id: string,
  after: number,
  seq: number,
  complete = false
) => ({ id, after_course_position: after, seq, complete });

describe("buildPathItems", () => {
  it("orders by after_course_position then seq, courses before steps at the same slot", () => {
    const items = buildPathItems(
      [course("c0", 0), course("c1", 1)],
      [step("s-b", 0, 2), step("s-a", 0, 1), step("s-end", 5, 0), step("s-first", -1, 0)]
    );
    expect(items.map((i) => i.key)).toEqual([
      "step:s-first",
      "course:c0",
      "step:s-a",
      "step:s-b",
      "course:c1",
      "step:s-end",
    ]);
  });

  it("applies the existing lock rule", () => {
    const items = buildPathItems(
      [course("c0", 0, "completed"), course("c1", 1, "in_progress")],
      [step("s0", 0, 0), step("s1", 1, 0, true)]
    );
    // c0 done, s0 open and unlocked, c1 locked behind s0, s1 complete.
    expect(items.map((i) => [i.key, i.locked])).toEqual([
      ["course:c0", false],
      ["step:s0", false],
      ["course:c1", true],
      ["step:s1", false],
    ]);
  });

  it("never locks the first item", () => {
    const items = buildPathItems([course("c0", 0)], [step("s0", 0, 0)]);
    expect(items[0].locked).toBe(false);
    expect(items[1].locked).toBe(true);
  });

  it("matches the course-only rule when a path has no steps", () => {
    const items = buildPathItems(
      [course("a", 0), course("b", 1), course("c", 2, "completed")],
      []
    );
    expect(items.map((i) => i.locked)).toEqual([false, true, false]);
    expect(items.every((i) => i.type === "course")).toBe(true);
  });
});
