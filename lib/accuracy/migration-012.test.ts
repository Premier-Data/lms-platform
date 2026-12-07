import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dir = join(process.cwd(), "supabase/migrations");
const strip = (s: string) =>
  s
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");
const code = strip(readFileSync(join(dir, "012_accuracy_coding_tool.sql"), "utf8"));
const verify = strip(readFileSync(join(dir, "012_verify.sql"), "utf8"));

describe("migration 012", () => {
  it("runs in one transaction and checks 011 first", () => {
    expect(code).toMatch(/^\s*begin;/);
    expect(code.trim()).toMatch(/commit;$/);
    expect(code).toContain("012 aborted: run 011 first");
  });

  it("is idempotent", () => {
    for (const m of code.matchAll(/create\s+(?:unique\s+)?(table|index)\s+(?!if not exists)/gi)) {
      throw new Error(`unguarded create ${m[1]}`);
    }
    expect(code).toContain("add column if not exists match_slug text");
    expect(code).toContain("drop constraint if exists accuracy_items_match_slug_check");
    expect(code).not.toMatch(/drop\s+(table|column)/i);
  });

  it("constrains match_slug", () => {
    expect(code).toContain("match_slug ~ '^pd-[0-9]+-[0-9]+$'");
  });

  it("creates the coder id table with RLS and no policies", () => {
    expect(code).toContain("references auth.users (id) on delete cascade");
    expect(code).toContain("length(coding_tool_user_id) between 1 and 100");
    expect(code).toContain("alter table public.accuracy_coder_ids enable row level security;");
    expect(code).not.toMatch(/create policy/i);
    expect(code).toMatch(
      /create unique index if not exists accuracy_coder_ids_tool_user_key\s+on public\.accuracy_coder_ids \(coding_tool_user_id\)/
    );
  });

  it("has a read-only verify file", () => {
    expect(verify).not.toMatch(/^\s*(insert|update|delete|alter|drop|create|truncate)\b/im);
    expect(verify).toContain("accuracy_coder_ids_tool_user_key");
    expect(verify).toContain("accuracy_items_match_slug_check");
  });
});
