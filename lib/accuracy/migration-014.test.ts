import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
const dir = join(process.cwd(), "supabase/migrations");
const strip = (s: string) =>
  s
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");
const code = strip(readFileSync(join(dir, "014_accuracy_fixture_uid.sql"), "utf8"));
const verify = strip(readFileSync(join(dir, "014_verify.sql"), "utf8"));
describe("migration 014", () => {
  it("runs in one transaction and checks 013 first", () => {
    expect(code).toMatch(/^\s*begin;/);
    expect(code.trim()).toMatch(/commit;$/);
    expect(code).toContain("014 aborted: run 013 first");
    expect(code).toContain("column_name = 'deleted_at'");
  });
  it("is idempotent and drops nothing", () => {
    expect(code).toContain("add column if not exists fixture_uid integer");
    expect(code).toContain("drop constraint if exists accuracy_items_fixture_uid_check");
    expect(code).not.toMatch(/drop\s+(table|column)/i);
    expect(code).not.toMatch(/create\s+(unique\s+)?index/i);
  });
  it("only allows positive fixture IDs", () => {
    expect(code).toContain("fixture_uid is null or fixture_uid > 0");
  });
  it("has a read-only verify file", () => {
    expect(verify).not.toMatch(/^\s*(insert|update|delete|alter|drop|create|truncate)\b/im);
    expect(verify).toContain("fixture_uid");
    expect(verify).toContain("accuracy_items_fixture_uid_check");
  });
});
