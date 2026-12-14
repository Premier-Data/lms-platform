import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SOCCER_STATS } from "./stat-catalog";
const dir = join(process.cwd(), "supabase/migrations");
const strip = (s: string) =>
  s
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");
const code = strip(readFileSync(join(dir, "015_accuracy_duels_other_group.sql"), "utf8"));
const verify = strip(readFileSync(join(dir, "015_verify.sql"), "utf8"));
describe("migration 015", () => {
  it("runs in one transaction and only updates group_name", () => {
    expect(code).toMatch(/^\s*begin;/);
    expect(code.trim()).toMatch(/commit;$/);
    expect(code).toContain("set group_name = 'Other'");
    expect(code).not.toMatch(/drop\s+|delete\s+from|insert\s+into/i);
  });
  it("names the same four codes the catalog puts in Other", () => {
    const inCatalog = SOCCER_STATS.filter((s) => s.group === "Other").map((s) => s.code.toLowerCase()).sort();
    const listed = [...code.matchAll(/'(\w+)'/g)].map((m) => m[1]).filter((c) => inCatalog.includes(c.toLowerCase()));
    expect(listed.map((c) => c.toLowerCase()).sort()).toEqual(inCatalog);
    expect(inCatalog).toHaveLength(4);
  });
  it("verify is read-only", () => {
    expect(verify).not.toMatch(/\b(insert|update|delete|drop|alter)\b/i);
  });
});
