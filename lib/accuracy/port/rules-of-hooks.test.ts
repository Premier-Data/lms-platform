// usePortT is a hook: it may only be called at the top of a function whose name starts with an
// uppercase letter, never in a loop or a condition.
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { I18N_SPECS, parse } from "./generated-files";

function nameOf(fn: ts.Node): string | null {
  if ((ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn)) && fn.name) return fn.name.text;
  let p: ts.Node | undefined = fn.parent;
  while (p && (ts.isCallExpression(p) || ts.isParenthesizedExpression(p))) p = p.parent;
  return p && ts.isVariableDeclaration(p) && ts.isIdentifier(p.name) ? p.name.text : null;
}

describe("usePortT call sites", () => {
  for (const spec of I18N_SPECS) {
    it(spec.target, () => {
      const sf = parse(spec.target);
      const bad: string[] = [];
      const visit = (n: ts.Node) => {
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "usePortT") {
          // The call must be the initializer of a top-level statement of a function body.
          const decl = n.parent;
          const stmt = decl?.parent?.parent;
          const block = stmt?.parent;
          const fn = block?.parent;
          const ok =
            ts.isVariableDeclaration(decl) &&
            ts.isVariableStatement(stmt) &&
            ts.isBlock(block) &&
            (ts.isFunctionDeclaration(fn) || ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) &&
            /^[A-Z]/.test(nameOf(fn) ?? "");
          if (!ok) bad.push(`line ${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`);
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
      expect(bad).toEqual([]);
    });
  }

  it("every file that calls usePortT imports it", () => {
    for (const spec of I18N_SPECS) {
      const sf = parse(spec.target);
      const text = sf.getFullText();
      if (/usePortT\(\)/.test(text)) expect(text, spec.target).toMatch(/import \{[^}]*usePortT[^}]*\} from "@\/lib\/accuracy\/port\/i18n-bridge"/);
      if (/\bbt\(/.test(text)) expect(text, spec.target).toMatch(/import \{[^}]*\bbt\b[^}]*\} from "@\/lib\/accuracy\/port\/i18n-bridge"/);
    }
  });
});
