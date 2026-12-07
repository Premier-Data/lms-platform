// Import rewrite for the port pipeline: dashboard module specifiers to LMS ones.
import ts from "typescript";
import type { PortSpec } from "./spec";

export type Edit = { start: number; end: number; text: string };

const COMPARE_COPIES = new Set([
  "xml-compare",
  "json-adapter",
  "overlap-window",
  "insights",
  "player-accuracy",
  "afl-player-accuracy",
  "player-category-tally",
  "check-category",
  "sort-analyst-options",
  "trainingPlanFocus",
]);

const API_SHIMS = new Set([
  "accuracyChecks",
  "analysts",
  "masterGroup",
  "fixtureReports",
  "disputes",
  "auth",
  "messages",
]);

/** Dashboard component specifier to the LMS one. */
const COMPONENTS: Record<string, string> = {
  "@/components/MasterEditModal": "@/components/accuracy-compare/MasterEditModal",
  "@/components/SportToggle": "@/components/accuracy-compare/SportToggle",
  "@/components/video/SkipControls": "@/components/accuracy-compare/SkipControls",
  "@/components/DisputesPanel": "@/components/accuracy-disputes/DisputesPanel",
  "@/components/DisputesDaily": "@/components/accuracy-disputes/DisputesDaily",
  "@/components/DisputesDailyDrill": "@/components/accuracy-disputes/DisputesDailyDrill",
  "@/components/UI/SortableTh": "@/components/accuracy-disputes/SortableTh",
  "@/components/auth/AuthContext": "@/lib/accuracy/port/auth",
  "@/components/accuracy/TrainingPlanPanel": "@/lib/accuracy/port/stubs/TrainingPlanPanel",
  "@/components/DisputesDashboard": "@/lib/accuracy/port/stubs/DisputesDashboard",
  "@/components/DisputesByMaster": "@/lib/accuracy/port/stubs/DisputesByMaster",
  "@/lib/analytics/disputeDashboard": "@/lib/accuracy/port/stubs/disputeDashboard",
  "@/lib/tableSort": "@/lib/accuracy/disputes/tableSort",
  "@/lib/exports/disputeResultsExcel": "@/lib/accuracy/port/stubs/disputeResultsExcel",
  "@/lib/exports/disputeDailyExcel": "@/lib/accuracy/port/stubs/disputeDailyExcel",
};

export function mapSpecifier(spec: string, port: PortSpec): string {
  if (!spec.startsWith("@/") && !spec.startsWith(".")) return spec; // package
  if (spec.startsWith(".")) {
    if (port.relativeMap && spec in port.relativeMap) return port.relativeMap[spec];
    if (port.keepRelative?.includes(spec)) return spec;
    throw new Error(`unmapped relative import "${spec}" in ${port.name}`);
  }
  if (spec in COMPONENTS) return COMPONENTS[spec];
  let m = /^@\/lib\/comparison\/([\w-]+)$/.exec(spec);
  if (m) {
    if (COMPARE_COPIES.has(m[1])) return `@/lib/accuracy/compare/${m[1]}`;
    if (m[1] === "trainingPlan" || m[1] === "trainingPlanDrills") {
      return `@/lib/accuracy/port/stubs/${m[1]}`;
    }
  }
  m = /^@\/lib\/api\/([\w-]+)$/.exec(spec);
  if (m && API_SHIMS.has(m[1])) return `@/lib/accuracy/port/api/${m[1]}`;
  m = /^@\/lib\/disputes\/([\w-]+)$/.exec(spec);
  if (m) return `@/lib/accuracy/disputes/${m[1]}`;
  throw new Error(`unmapped import "${spec}" in ${port.name}`);
}

/**
 * Edits that rewrite every import/export module specifier. Named symbols listed in
 * `symbolRedirects` are split out of their declaration into a new import line.
 */
export function importEdits(sf: ts.SourceFile, text: string, port: PortSpec): Edit[] {
  const edits: Edit[] = [];
  const redirects = port.symbolRedirects ?? [];
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) && !ts.isExportDeclaration(stmt)) continue;
    const ms = stmt.moduleSpecifier;
    if (!ms || !ts.isStringLiteral(ms)) continue;
    const from = ms.text;
    const to = mapSpecifier(from, port);
    const matching = redirects.filter((r) => r.from === from);
    if (
      matching.length > 0 &&
      ts.isImportDeclaration(stmt) &&
      stmt.importClause?.namedBindings &&
      ts.isNamedImports(stmt.importClause.namedBindings)
    ) {
      const clause = stmt.importClause;
      const named = clause.namedBindings as ts.NamedImports;
      const moved: string[] = [];
      const stay: string[] = [];
      const extra: string[] = [];
      for (const el of named.elements) {
        const r = matching.find((x) => x.name === (el.propertyName ?? el.name).text);
        if (r) {
          moved.push(el.getText(sf));
          extra.push(`import { ${el.getText(sf)} } from "${r.to}";`);
        } else stay.push(el.getText(sf));
      }
      if (moved.length > 0) {
        const typeKw = clause.isTypeOnly ? "type " : "";
        const parts: string[] = [];
        if (clause.name) parts.push(clause.name.text);
        if (stay.length > 0) parts.push(`{ ${stay.join(", ")} }`);
        const keep =
          parts.length > 0 ? `import ${typeKw}${parts.join(", ")} from "${to}";\n` : "";
        edits.push({
          start: stmt.getStart(sf),
          end: stmt.getEnd(),
          text: keep + extra.join("\n"),
        });
        continue;
      }
    }
    if (to !== from) {
      edits.push({ start: ms.getStart(sf), end: ms.getEnd(), text: JSON.stringify(to) });
    }
  }
  // Dynamic imports: await import("@/lib/exports/...").
  const visit = (n: ts.Node) => {
    if (
      ts.isCallExpression(n) &&
      n.expression.kind === ts.SyntaxKind.ImportKeyword &&
      n.arguments.length === 1 &&
      ts.isStringLiteral(n.arguments[0])
    ) {
      const arg = n.arguments[0] as ts.StringLiteral;
      const to = mapSpecifier(arg.text, port);
      if (to !== arg.text) edits.push({ start: arg.getStart(sf), end: arg.getEnd(), text: JSON.stringify(to) });
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return edits;
}

export function applyEdits(text: string, edits: Edit[]): string {
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].start < sorted[i - 1].end) {
      throw new Error(
        `overlapping edits at ${sorted[i - 1].start}-${sorted[i - 1].end} and ${sorted[i].start}`
      );
    }
  }
  let out = text;
  for (let i = sorted.length - 1; i >= 0; i--) {
    out = out.slice(0, sorted[i].start) + sorted[i].text + out.slice(sorted[i].end);
  }
  return out;
}
