// Every message of the new namespaces compiles as ICU in both languages.
import { IntlMessageFormat } from "intl-messageformat";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import vi from "../../../messages/vi.json";

type Tree = Record<string, unknown>;
const NAMESPACES = ["accuracyCompare", "accuracyHistory", "accuracyDisputes", "accuracyNotify", "accuracySteps"] as const;

function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) =>
    typeof v === "string" ? [[prefix + k, v] as [string, string]] : leaves(v as Tree, `${prefix}${k}.`)
  );
}

describe("ICU messages", () => {
  for (const [locale, messages] of [["en", en], ["vi", vi]] as const) {
    for (const ns of NAMESPACES) {
      it(`${locale} ${ns} compiles and formats`, () => {
        for (const [key, text] of leaves((messages as Tree)[ns] as Tree)) {
          expect(() => new IntlMessageFormat(text, locale), `${ns}.${key}`).not.toThrow();
        }
      });
    }
  }

  it("literal braces and angle brackets survive formatting", () => {
    const msg = new IntlMessageFormat((en as Tree & { accuracyCompare: { CompareClient: Record<string, string> } }).accuracyCompare.CompareClient.that_file_has_no_match_entries_xml_insta, "en");
    expect(msg.format({})).toContain("'<'instance>".replace("'<'", "<"));
  });

  it("placeholders are filled", () => {
    const text = (en as unknown as { accuracyCompare: { CompareClient: Record<string, string> } }).accuracyCompare.CompareClient.p0_of_p1_player_p2_match_on_p3;
    expect(new IntlMessageFormat(text, "en").format({ p0: 3, p1: 5, p2: "s", p3: "Passes" })).toBe("3 of 5 players match on Passes");
  });
});
