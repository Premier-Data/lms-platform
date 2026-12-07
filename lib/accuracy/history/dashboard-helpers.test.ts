// Snippet drift: the copied helpers equal the dashboard functions (whitespace and the dash
// character in a comment or string aside). Skipped when the dashboard folder is absent.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { accColor, formatDate, fridayWeekKey, fridayWeekLabel, fridayWeekStart, pct } from "./dashboard-helpers";

const SOURCE = join(
  process.env.ACCURACY_REPORTING_UI_DIR || "C:\\Users\\AndyDin\\reporting-dashboard\\reporting-ui",
  "app",
  "accuracy-checks",
  "page.tsx"
);
const NAMES = ["pct", "accColor", "formatDate", "fridayWeekStart", "fridayWeekKey", "fridayWeekLabel"];

function topLevelFunction(source: string, name: string): string | null {
  const sf = ts.createSourceFile("x.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  for (const s of sf.statements) {
    if (ts.isFunctionDeclaration(s) && s.name?.text === name) return s.getText(sf);
  }
  return null;
}

const norm = (s: string) =>
  s
    .replace(/\/\/[^\n]*/g, "")
    .replace(/^export\s+/, "")
    .replace(/\\u2013|\u2013|\u00e2\u20ac\u201c/g, "-")
    .replace(/\s+/g, "")
    .replace(/;/g, "");

describe.skipIf(!existsSync(SOURCE))("dashboard helpers match the dashboard page", () => {
  const dashboard = existsSync(SOURCE) ? readFileSync(SOURCE, "utf8").replace(/\r\n/g, "\n") : "";
  const mine = readFileSync(join(__dirname, "dashboard-helpers.ts"), "utf8");
  for (const name of NAMES) {
    it(name, () => {
      const a = topLevelFunction(dashboard, name);
      const b = topLevelFunction(mine, name);
      expect(a, `dashboard function ${name}`).not.toBeNull();
      expect(b, `copied function ${name}`).not.toBeNull();
      expect(norm(b!)).toBe(norm(a!));
    });
  }
});

describe("dashboard helpers", () => {
  it("pct and colour bands", () => {
    expect(pct(0.5556)).toBe("55.6%");
    expect(accColor(0.9)).toBe("text-emerald-600");
    expect(accColor(0.85)).toBe("text-yellow-500");
    expect(accColor(0.75)).toBe("text-orange-500");
    expect(accColor(0.5)).toBe("text-red-600");
  });
  it("Friday weeks start on Friday and span to Thursday", () => {
    // Wed 2026-05-20 belongs to the week that started on Fri 2026-05-15.
    expect(fridayWeekKey("2026-05-20T12:00:00")).toBe("2026-05-15");
    expect(fridayWeekStart("2026-05-15T12:00:00").getUTCDay()).toBe(5);
    expect(fridayWeekLabel("2026-05-15")).toContain("21");
    expect(fridayWeekLabel("bad")).toBe("bad");
  });
  it("formatDate renders day, short month and year", () => {
    expect(formatDate("2026-05-20T12:00:00Z")).toMatch(/2026/);
  });
});
