import { describe, expect, it } from "vitest";
import { splitEntries, toEntries, type PathEntry } from "./path-assembly";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const course = (n: number): PathEntry => ({ type: "course", course_id: id(n) });
const item = (n: number): PathEntry => ({ type: "accuracy", item_id: id(100 + n) });

function roundTrip(entries: PathEntry[]) {
  const s = splitEntries(entries);
  if (!s.ok) throw new Error(s.error);
  const courses = s.courseIds.map((course_id, position) => ({ course_id, position }));
  const steps = s.steps.map((st, i) => ({
    id: `s${i}`,
    kind: "practice" as const,
    title: "t",
    ...st,
  }));
  return { s, back: toEntries(courses, steps) };
}

describe("splitEntries", () => {
  it("places items before, between and after courses", () => {
    const entries = [item(1), course(1), item(2), course(2), item(3)];
    const { s, back } = roundTrip(entries);
    expect(s).toMatchObject({ ok: true, courseIds: [id(1), id(2)] });
    expect(s.ok && s.steps).toEqual([
      { item_id: id(101), after_course_position: -1, seq: 0 },
      { item_id: id(102), after_course_position: 0, seq: 0 },
      { item_id: id(103), after_course_position: 1, seq: 0 },
    ]);
    expect(back).toEqual(entries);
  });
  it("keeps seq for items after the same course", () => {
    const entries = [course(1), item(1), item(2), item(3)];
    const { s, back } = roundTrip(entries);
    expect(s.ok && s.steps.map((x) => x.seq)).toEqual([0, 1, 2]);
    expect(back).toEqual(entries);
  });
  it("handles items only", () => {
    const entries = [item(1), item(2)];
    expect(roundTrip(entries).back).toEqual(entries);
  });
  it("rejects a duplicate item or course", () => {
    expect(splitEntries([item(1), course(1), item(1)]).ok).toBe(false);
    expect(splitEntries([course(1), course(1)]).ok).toBe(false);
  });
  it("rejects bad shapes", () => {
    expect(splitEntries("x").ok).toBe(false);
    expect(splitEntries([{ type: "course", course_id: "nope" }]).ok).toBe(false);
    expect(splitEntries([{ type: "other" }]).ok).toBe(false);
    expect(splitEntries(Array.from({ length: 201 }, (_, i) => item(i))).ok).toBe(false);
  });
  it("re-bases positions when a course is removed", () => {
    const full = [course(1), item(1), course(2), item(2)];
    const without = [course(2), item(1), item(2)];
    expect(roundTrip(full).back).toEqual(full);
    const { s, back } = roundTrip(without);
    expect(s.ok && s.steps.map((x) => x.after_course_position)).toEqual([0, 0]);
    expect(back).toEqual(without);
  });
});
