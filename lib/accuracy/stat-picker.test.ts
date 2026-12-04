import { describe, expect, it } from "vitest";
import { filterStats, groupStats, toggleGroup, toggleOne, toggleVisible, type PickerStat } from "./stat-picker";

const catalog: PickerStat[] = [
  { code: "kick", name: "Effective Kick", group: "Disposals" },
  { code: "handball", name: "Effective Handball", group: "Disposals" },
  { code: "Goal", name: "Shot", group: "Scoring" },
  { code: "behind", name: "Behind", group: "Scoring" },
  { code: "setshot", name: "Set Shot", group: "Scoring" },
];

describe("stat picker helpers", () => {
  it("search matches name or code, keeping catalog order", () => {
    expect(filterStats(catalog, "shot").map((s) => s.code)).toEqual(["Goal", "setshot"]);
    expect(filterStats(catalog, "GOAL").map((s) => s.code)).toEqual(["Goal"]);
    expect(filterStats(catalog, "  ")).toHaveLength(5);
  });

  it("groups keep first-seen order", () => {
    expect(groupStats(catalog).map((g) => [g.group, g.stats.length])).toEqual([
      ["Disposals", 2],
      ["Scoring", 3],
    ]);
  });

  it("select all in a group only touches that group's visible rows", () => {
    const visible = filterStats(catalog, "shot");
    expect(toggleGroup(catalog, ["kick"], visible, "Scoring", true)).toEqual(["kick", "Goal", "setshot"]);
    expect(toggleGroup(catalog, [], visible, "Disposals", true)).toEqual([]);
  });

  it("clearing a group leaves hidden rows and other groups alone", () => {
    const visible = filterStats(catalog, "shot");
    const value = ["kick", "Goal", "behind", "setshot"];
    expect(toggleGroup(catalog, value, visible, "Scoring", false)).toEqual(["kick", "behind"]);
  });

  it("select and clear all shown, and toggle one", () => {
    const visible = filterStats(catalog, "kick");
    expect(toggleVisible(catalog, ["Goal"], visible, true)).toEqual(["kick", "Goal"]);
    expect(toggleVisible(catalog, ["kick", "Goal"], visible, false)).toEqual(["Goal"]);
    expect(toggleOne(catalog, ["Goal"], "handball")).toEqual(["handball", "Goal"]);
    expect(toggleOne(catalog, ["Goal"], "goal")).toEqual([]);
  });
});