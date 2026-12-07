// A generated file has no user-visible English left: running the extraction pass over the
// committed output finds nothing. Every tx() and bt() key it uses exists in both languages.
import ts from "typescript";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import vi from "../../../messages/vi.json";
import { extractI18n } from "./extract-i18n";
import { I18N_SPECS, parse, read } from "./generated-files";
import { MESSAGE_NAMESPACE } from "./spec";

type Tree = Record<string, unknown>;
const lookup = (messages: unknown, key: string): unknown =>
  key.split(".").reduce<unknown>((cur, seg) => (cur && typeof cur === "object" ? (cur as Tree)[seg] : undefined), (messages as Tree)[MESSAGE_NAMESPACE]);

describe("generated files", () => {
  for (const spec of I18N_SPECS) {
    it(`${spec.target} has no hard-coded UI text left`, () => {
      const r = extractI18n(parse(spec.target), { fileKey: spec.name, extractReturnsIn: [] });
      expect(r.entries.map((e) => e.sourceText)).toEqual([]);
    });

    it(`${spec.target} only uses keys that exist in en and vi`, () => {
      const text = parse(spec.target).getFullText();
      const keys = [...text.matchAll(/\b(?:tx|bt)\(\s*"([^"]+)"/g)].map((m) => m[1]);
      for (const key of keys) {
        expect(typeof lookup(en, key), `en ${key}`).toBe("string");
        expect(typeof lookup(vi, key), `vi ${key}`).toBe("string");
      }
    });
  }
});
describe("enum-derived labels", () => {
  it("no tab, filter or chart label renders a raw enum value or a fixed English series name", () => {
    const disputes = read("components/accuracy-disputes/DisputesClient.tsx");
    expect(disputes).not.toMatch(/:\s*t\}/);
    expect(disputes).not.toMatch(/^\s*\{f\}\s*$/m);
    expect(disputes).not.toMatch(/\{filter === "all" \? "" : filter\}/);
    const chart = read("components/accuracy-history/AccuracyTrendChart.tsx");
    expect(chart).not.toMatch(/name="(Accuracy|Trend)"/);
    expect(chart).not.toMatch(/\? "Trend" : "Accuracy"/);
  });
});

// Text handed to window.confirm or a master-save message setter must come from tx() or bt(),
// never from a string, a template literal or a concatenation.
// Scope: the master-correction workflow. The comparison page also has an upload and save-allocation flow
// that the LMS hides (PORT.readOnlySource), so its own setters are not checked here.
const FEEDBACK_CALL = /^(window\.confirm|setMasterSaveMsg|setSaveMsg)$/;
function literalFeedback(file: ts.SourceFile, calls: RegExp = FEEDBACK_CALL): string[] {
  const found: string[] = [];
  const hasLiteral = (n: ts.Node): boolean => {
    if (ts.isCallExpression(n) && /^(tx|bt)$/.test(n.expression.getText())) return false;
    if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) && /[A-Za-z]{2}/.test(n.text)) return true;
    return n.getChildren().some(hasLiteral);
  };
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && calls.test(n.expression.getText()) && n.arguments.some(hasLiteral)) found.push(n.getText().slice(0, 80));
    ts.forEachChild(n, visit);
  };
  visit(file);
  return found;
}
const expectNoLiteral = (file: ts.SourceFile, calls: RegExp) => expect(literalFeedback(file, calls)).toEqual([]);
describe("feedback messages", () => {
  for (const spec of I18N_SPECS) {
    it(`${spec.target} passes no literal or template text to confirm or master-save message setters`, () => {
      if (spec.name === "CompareClient") return expectNoLiteral(parse(spec.target), /^(window\.confirm|setMasterSaveMsg)$/);
      expect(literalFeedback(parse(spec.target))).toEqual([]);
    });
  }
  it("the detector flags concatenated and template-literal messages", () => {
    const bad = ts.createSourceFile("x.tsx", 'window.confirm(`Sure ${n} items` + "x"); setSaveMsg("Saved. " + n); setMasterSaveMsg(`Saved ${n}`); window.confirm(tx("k", { n }));', ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    expect(literalFeedback(bad)).toHaveLength(3);
  });
});