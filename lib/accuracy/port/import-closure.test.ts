// Import closure: every import of a ported file, shim or stub resolves, no dashboard-only module
// is left, and every name imported from a shim or stub is exported by it.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { ALL_SPECS } from "./specs";
import { parse, read, ROOT } from "./generated-files";

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(join(ROOT, dir))) return out;
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name)) out.push(rel);
  }
  return out;
}

const FILES = [
  ...new Set([
    ...ALL_SPECS.map((s) => s.target),
    ...walk("lib/accuracy/port"),
    "components/accuracy-disputes/DisputeComments.tsx",
    "components/accuracy-history/HistoryClient.tsx",
  ]),
].filter((f) => !f.endsWith(".test.ts"));

const EXTS = [".ts", ".tsx", "/index.ts", "/index.tsx"];
const resolveLocal = (spec: string): string | null => {
  const base = spec.replace(/^@\//, "");
  for (const e of ["", ...EXTS]) {
    const rel = base + e;
    if (existsSync(join(ROOT, rel)) && statSync(join(ROOT, rel)).isFile()) return rel;
  }
  return null;
};

function imports(rel: string) {
  const sf = parse(rel);
  const out: { spec: string; names: string[]; line: number; typeOnly: boolean }[] = [];
  for (const s of sf.statements) {
    if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier)) continue;
    const names: string[] = [];
    const c = s.importClause;
    if (c?.name) names.push("default");
    if (c?.namedBindings && ts.isNamedImports(c.namedBindings)) {
      for (const el of c.namedBindings.elements) names.push((el.propertyName ?? el.name).text);
    }
    out.push({ spec: s.moduleSpecifier.text, names, line: 0, typeOnly: !!c?.isTypeOnly });
  }
  return out;
}

function exportsOf(rel: string): Set<string> {
  const sf = parse(rel);
  const out = new Set<string>();
  for (const s of sf.statements) {
    const mods = ts.canHaveModifiers(s) ? ts.getModifiers(s) : undefined;
    const exported = mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    const isDefault = mods?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
    if (exported && isDefault) out.add("default");
    if (exported && (ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s) || ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s)) && s.name) out.add(s.name.text);
    if (exported && ts.isVariableStatement(s)) {
      for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name)) out.add(d.name.text);
    }
    if (ts.isExportDeclaration(s) && s.exportClause && ts.isNamedExports(s.exportClause)) {
      for (const el of s.exportClause.elements) out.add(el.name.text);
    }
  }
  return out;
}

describe("import closure", () => {
  it("covers the ported files, the shims and the stubs", () => {
    expect(FILES.length).toBeGreaterThan(40);
  });

  for (const file of FILES) {
    it(file, () => {
      for (const imp of imports(file)) {
        if (imp.spec.startsWith("./") || imp.spec.startsWith("../")) {
          const dir = file.split("/").slice(0, -1).join("/");
          const target = resolveLocal(`${dir}/${imp.spec}`.replace(/\/\.\//g, "/"));
          expect(target, `${file} imports ${imp.spec}`).not.toBeNull();
          continue;
        }
        if (imp.spec.startsWith("@/")) {
          // Dashboard-only prefixes must have been rewritten.
          for (const p of ["@/lib/api/", "@/components/auth", "@/lib/analytics", "@/lib/supabase", "@/lib/comparison/", "@/lib/disputes/", "@/lib/exports/"]) {
            if (!file.startsWith("lib/accuracy/port/") || p !== "@/lib/supabase") {
              expect(imp.spec.startsWith(p), `${file} still imports ${imp.spec}`).toBe(false);
            }
          }
          const target = resolveLocal(imp.spec);
          expect(target, `${file} imports ${imp.spec}`).not.toBeNull();
          // Names from a shim or stub must be exported by it.
          if (target && /^lib\/accuracy\/port\/(api|stubs)\/|^lib\/accuracy\/port\/(context|auth|i18n-bridge)\.tsx?$/.test(target)) {
            const exported = exportsOf(target);
            for (const name of imp.names) expect(exported.has(name), `${file}: ${name} is not exported by ${target}`).toBe(true);
          }
          continue;
        }
        // A package: installed. Node built-ins are always there.
        if (imp.spec.startsWith("node:")) continue;
        const pkg = imp.spec.startsWith("@") ? imp.spec.split("/").slice(0, 2).join("/") : imp.spec.split("/")[0];
        expect(existsSync(join(ROOT, "node_modules", pkg)), `${file} imports ${imp.spec}`).toBe(true);
      }
    });
  }

  it("no ported file takes serializeInstancesToJson from json-adapter", () => {
    for (const spec of ALL_SPECS) {
      const text = read(spec.target);
      expect(text, spec.target).not.toMatch(/import \{[^}]*serializeInstancesToJson[^}]*\} from "[^"]*json-adapter"/);
    }
  });

  it("the stat shims do not import server-only modules", () => {
    for (const file of FILES.filter((f) => f.startsWith("lib/accuracy/port/") || f.startsWith("components/"))) {
      for (const imp of imports(file)) {
        expect(imp.spec, file).not.toMatch(/^@\/lib\/supabase\/(admin|server)$/);
        expect(imp.spec, file).not.toBe("next/headers");
      }
    }
  });
});
