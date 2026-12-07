import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dir = join(process.cwd(), "supabase/migrations");
const strip = (s: string) =>
  s
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");
const code = strip(readFileSync(join(dir, "011_accuracy_disputes.sql"), "utf8"));
const verify = strip(readFileSync(join(dir, "011_verify.sql"), "utf8"));

describe("migration 011", () => {
  it("runs in one transaction and checks 010 first", () => {
    expect(code).toMatch(/^\s*begin;/);
    expect(code.trim()).toMatch(/commit;$/);
    expect(code).toContain("011 aborted: run 010 first");
  });

  it("is idempotent", () => {
    for (const m of code.matchAll(/create\s+(?:unique\s+)?(table|index)\s+(?!if not exists)/gi)) {
      throw new Error(`unguarded create ${m[1]}`);
    }
    expect(code).not.toMatch(/drop\s+(table|column)/i);
  });

  it("enables RLS on both tables with SELECT policies only", () => {
    expect(code).toContain("alter table public.accuracy_disputes enable row level security;");
    expect(code).toContain("alter table public.accuracy_dispute_comments enable row level security;");
    const creates = [...code.matchAll(/create policy "([^"]+)"[\s\S]*?for (\w+)/gi)];
    expect(creates.map((m) => [m[1], m[2].toLowerCase()])).toEqual([
      ["accuracy_disputes select", "select"],
      ["accuracy_dispute_comments select", "select"],
    ]);
    for (const [, name] of creates) expect(code).toContain(`drop policy if exists "${name}"`);
    expect(code).not.toMatch(/for\s+(insert|update|delete|all)/i);
  });

  it("has the unique partial index on live rows", () => {
    expect(code).toMatch(
      /create unique index if not exists accuracy_disputes_row_key\s+on public\.accuracy_disputes \(result_id, instance_id, side\)\s+where deleted_at is null/
    );
  });

  it("constrains side, category, status and comment length", () => {
    expect(code).toContain("side in ('master', 'analyst')");
    expect(code).toContain("'player_identification', 'stat_difference', 'timing_comparison'");
    expect(code).toContain("status in ('open', 'confirmed', 'denied')");
    expect(code).toContain("char_length(body) between 1 and 2000");
  });

  it("cascades from the attempt and the dispute", () => {
    expect(code).toContain("references public.accuracy_results (id) on delete cascade");
    expect(code).toContain("references public.accuracy_disputes (id) on delete cascade");
  });

  it("has a read-only verify file", () => {
    expect(verify).not.toMatch(/^\s*(insert|update|delete|alter|drop|create|truncate)\b/im);
    expect(verify).toContain("accuracy_disputes_row_key");
  });
});
