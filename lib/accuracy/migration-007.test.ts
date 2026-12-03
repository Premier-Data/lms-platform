import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(join(process.cwd(), "supabase/migrations/007_accuracy_path.sql"), "utf8");
const noComments = sql
  .split("\n")
  .filter((l) => !l.trim().startsWith("--"))
  .join("\n");

function tableBlock(name: string): string {
  const m = new RegExp(`create table if not exists public\\.${name} \\(([\\s\\S]*?)\\n\\);`).exec(noComments);
  if (!m) throw new Error(`table ${name} not found`);
  return m[1];
}

describe("migration 007", () => {
  it("has RLS and no policies on the JSON tables", () => {
    for (const t of ["accuracy_item_masters", "accuracy_result_files"]) {
      expect(noComments).toContain(`alter table public.${t} enable row level security;`);
      expect(noComments).not.toMatch(new RegExp(`create policy "[^"]*" on public\\.${t}\\b`));
    }
  });
  it("only creates select policies", () => {
    const policies = noComments.match(/create policy[\s\S]*?;/g) ?? [];
    expect(policies.length).toBeGreaterThan(0);
    for (const p of policies) expect(p).toMatch(/for select to authenticated/);
    expect(noComments).not.toMatch(/for (insert|update|delete|all)/i);
  });
  it("enables RLS on every table", () => {
    const tables = [...noComments.matchAll(/create table if not exists public\.(\w+)/g)].map((m) => m[1]);
    expect(tables.length).toBeGreaterThanOrEqual(8);
    for (const t of tables) expect(noComments).toContain(`alter table public.${t} enable row level security;`);
  });
  it("path steps reference an item and are unique per path", () => {
    const b = tableBlock("path_accuracy_steps");
    expect(b).toMatch(/unique \(path_id, item_id\)/);
    expect(b).toMatch(/item_id uuid not null references public\.accuracy_items/);
    expect(b).not.toMatch(/\b(kind|title|video_url|round_id|category_id)\b/);
  });
  it("rounds are library-wide", () => {
    expect(tableBlock("accuracy_rounds")).not.toMatch(/path_id/);
  });
  it("results record the master file used", () => {
    expect(tableBlock("accuracy_results")).toMatch(/master_file_name/);
  });
});
