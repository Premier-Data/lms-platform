import { describe, expect, it } from "vitest";
import { buildListItems, summarizeSteps, type ListStepInput } from "./list-items";

const course = (id: string, position: number) => ({
  course_id: id,
  position,
  course: id.toUpperCase(),
});
const step = (
  id: string,
  after: number,
  kind: ListStepInput["kind"] = "specific_stats",
  seq = 0
): ListStepInput => ({ id, kind, title: id, after_course_position: after, seq });

const seq = (items: ReturnType<typeof buildListItems>) =>
  items.map((i) => `${i.n}:${i.type === "course" ? i.course : i.step.id}`);

describe("buildListItems", () => {
  const courses = [course("a", 0), course("b", 1), course("c", 2)];

  it("places steps before the first course, after a middle course and at the end, numbered continuously", () => {
    const items = buildListItems(courses, [
      step("end", 2),
      step("mid", 1),
      step("first", -1),
    ]);
    expect(seq(items)).toEqual([
      "1:first",
      "2:A",
      "3:B",
      "4:mid",
      "5:C",
      "6:end",
    ]);
  });

  it("orders steps in the same slot by seq", () => {
    const items = buildListItems(courses, [step("y", 0, "golden_accuracy", 2), step("x", 0, "practice", 1)]);
    expect(seq(items)).toEqual(["1:A", "2:x", "3:y", "4:B", "5:C"]);
  });

  it("leaves a path without steps as the plain numbered courses", () => {
    const items = buildListItems(courses, []);
    expect(seq(items)).toEqual(["1:A", "2:B", "3:C"]);
    expect(items.every((i) => i.type === "course")).toBe(true);
  });
});

describe("summarizeSteps", () => {
  it("counts per kind and omits empty kinds", () => {
    expect(
      summarizeSteps([{ kind: "golden_accuracy" }, { kind: "specific_stats" }, { kind: "specific_stats" }])
    ).toEqual({
      total: 3,
      byKind: [
        { kind: "specific_stats", count: 2 },
        { kind: "golden_accuracy", count: 1 },
      ],
    });
    expect(summarizeSteps([])).toEqual({ total: 0, byKind: [] });
  });
});
