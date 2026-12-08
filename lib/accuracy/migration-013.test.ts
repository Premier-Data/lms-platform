import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
const dir = join(process.cwd(), "supabase/migrations");
const strip = (s: string) =>
  s
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");
const code = strip(readFileSync(join(dir, "013_accuracy_history_delete.sql"), "utf8"));
const verify = strip(readFileSync(join(dir, "013_verify.sql"), "utf8"));
describe("migration 013", () => {
  it("runs in one transaction and checks 010 first", () => {
    expect(code).toMatch(/^\s*begin;/);
    expect(code.trim()).toMatch(/commit;$/);
    expect(code).toContain("013 aborted: run 010 first");
    expect(code).toContain("column_name = 'check_no'");
  });
  it("is idempotent and drops nothing", () => {
    for (const m of code.matchAll(/create\s+(?:unique\s+)?(table|index)\s+(?!if not exists)/gi)) {
      throw new Error(`unguarded create ${m[1]}`);
    }
    expect(code).toContain("add column if not exists deleted_at timestamptz");
    expect(code).toContain("add column if not exists deleted_by text");
    expect(code).toContain("add column if not exists category text");
    expect(code).toContain("drop constraint if exists accuracy_results_category_check");
    expect(code).not.toMatch(/drop\s+(table|column)/i);
  });
  it("constrains category to the three dashboard values", () => {
    expect(code).toContain("category in ('full_game', 'specific_stats', 'golden_accuracy')");
  });
  it("has a read-only verify file", () => {
    expect(verify).not.toMatch(/^\s*(insert|update|delete|alter|drop|create|truncate)\b/im);
    expect(verify).toContain("deleted_at");
    expect(verify).toContain("accuracy_results_category_check");
  });
});
