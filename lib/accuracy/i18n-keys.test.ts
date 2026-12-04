import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import vi from "../../messages/vi.json";

type Tree = Record<string, unknown>;

function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) =>
    typeof v === "string" ? [[prefix + k, v] as [string, string]] : leaves(v as Tree, `${prefix}${k}.`)
  );
}

describe("accuracy messages", () => {
  for (const ns of ["accuracyBuilder", "accuracySteps"] as const) {
    it(`${ns} has the same keys in en and vi and no empty values`, () => {
      const a = leaves((en as Tree)[ns] as Tree);
      const b = leaves((vi as Tree)[ns] as Tree);
      expect(a.map(([k]) => k).sort()).toEqual(b.map(([k]) => k).sort());
      for (const [k, v] of [...a, ...b]) expect(v.trim(), k).not.toBe("");
    });
  }

  it("plural messages keep the same placeholder in both languages", () => {
    const en2 = new Map(leaves((en as Tree).accuracyBuilder as Tree));
    for (const [k, v] of leaves((vi as Tree).accuracyBuilder as Tree)) {
      expect(v.includes("{count"), k).toBe((en2.get(k) ?? "").includes("{count"));
    }
  });

  it("the new keys exist", () => {
    expect((en as Tree).accuracySteps).toHaveProperty("sport");
    expect((vi as Tree).accuracySteps).toHaveProperty("sport");
    for (const k of ["tabTemplates", "tabRounds", "selectAllGroup", "templateNote", "roundsAreLabels"]) {
      expect((en as Tree).accuracyBuilder).toHaveProperty(k);
    }
  });
});