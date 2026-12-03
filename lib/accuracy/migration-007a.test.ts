import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  join(process.cwd(), "supabase/migrations/007a_convert_old_accuracy_draft.sql"),
  "utf8"
);
const code = sql
  .split("\n")
  .filter((l) => !l.trim().startsWith("--"))
  .join("\n");

const ACCURACY_TABLES = new Set([
  "accuracy_result_files",
  "path_step_progress",
  "accuracy_results",
  "accuracy_step_masters",
  "path_accuracy_steps",
  "accuracy_stat_categories",
  "accuracy_rounds",
]);

describe("migration 007a", () => {
  it("runs in one transaction", () => {
    expect(code).toMatch(/^\s*begin;/);
    expect(code.trim()).toMatch(/commit;$/);
  });

  it("counts rows and raises before any drop", () => {
    const count = code.indexOf("select count(*)");
    const raise = code.indexOf("raise exception");
    const firstDrop = code.indexOf("drop table");
    expect(count).toBeGreaterThan(-1);
    expect(raise).toBeGreaterThan(count);
    expect(firstDrop).toBeGreaterThan(raise);
  });

  it("drops only accuracy tables, with if exists", () => {
    const drops = [...code.matchAll(/drop\s+(\w+)(?:\s+if exists)?\s+([\w.]+)/gi)];
    expect(drops.length).toBeGreaterThan(0);
    for (const d of drops) {
      expect(d[1].toLowerCase()).toBe("table");
      const name = d[2].replace(/^public\./, "");
      expect(ACCURACY_TABLES.has(name)).toBe(true);
    }
    expect(code).not.toMatch(/drop\s+table\s+(?!if exists)/i);
    expect(code).not.toMatch(/cascade/i);
    expect(code).not.toMatch(/\b(delete|truncate)\b/i);
  });

  it("checks every table it drops", () => {
    for (const t of ACCURACY_TABLES) {
      expect(code).toContain(`'${t}'`);
      expect(code).toContain(`drop table if exists public.${t};`);
    }
  });

  it("drops children before parents", () => {
    const pos = (t: string) => code.indexOf(`drop table if exists public.${t};`);
    expect(pos("accuracy_result_files")).toBeLessThan(pos("accuracy_results"));
    expect(pos("accuracy_results")).toBeLessThan(pos("path_accuracy_steps"));
    expect(pos("path_step_progress")).toBeLessThan(pos("path_accuracy_steps"));
    expect(pos("accuracy_step_masters")).toBeLessThan(pos("path_accuracy_steps"));
    expect(pos("accuracy_stat_categories")).toBeLessThan(pos("accuracy_rounds"));
  });

  it("does nothing when the old draft is absent", () => {
    expect(code).toContain("is_old_draft");
    expect(code).toMatch(/if not is_old_draft then[\s\S]*?return;/);
  });
});
