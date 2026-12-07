import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dir = join(process.cwd(), "supabase/migrations");
const strip = (s: string) =>
  s
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");
const code = strip(readFileSync(join(dir, "009_accuracy_master_versions.sql"), "utf8"));
const verify = strip(readFileSync(join(dir, "009_verify.sql"), "utf8"));

describe("migration 009", () => {
  it("runs in one transaction and checks 008 first", () => {
    expect(code).toMatch(/^\s*begin;/);
    expect(code.trim()).toMatch(/commit;$/);
    expect(code).toContain("009 aborted: run 008 first");
    expect(code.indexOf("raise exception")).toBeLessThan(code.search(/\bcreate table\b/i));
  });

  it("is idempotent", () => {
    for (const m of code.matchAll(/create\s+(?:unique\s+)?(table|index)\s+(?!if not exists)/gi)) {
      throw new Error(`unguarded create ${m[1]}`);
    }
    for (const m of code.matchAll(/add\s+column\s+(?!if not exists)/gi)) {
      throw new Error(`unguarded add column ${m[0]}`);
    }
    expect(code).toContain("create table if not exists public.accuracy_master_versions");
    expect(code).toMatch(/create or replace function public\.accuracy_master_before/);
    expect(code).toMatch(/create or replace function public\.accuracy_master_after/);
    expect(code).toMatch(/create or replace function public\.accuracy_master_versions_guard/);
    for (const t of [
      "accuracy_master_before_trg",
      "accuracy_master_after_trg",
      "accuracy_master_versions_guard_trg",
    ]) {
      expect(code).toContain(`drop trigger if exists ${t}`);
    }
    expect(code).toContain("where not exists");
  });

  it("enables RLS and adds no policy", () => {
    expect(code).toContain("alter table public.accuracy_master_versions enable row level security;");
    expect(code).not.toMatch(/create policy/i);
  });

  it("does not drop or truncate", () => {
    expect(code).not.toMatch(/drop\s+(table|column)/i);
    expect(code).not.toMatch(/\btruncate\b/i);
    expect(code).not.toMatch(/delete\s+from/i);
  });

  it("limits source to upload, edit, backfill", () => {
    expect(code).toMatch(/source text not null default 'upload' check \(source in \('upload', 'edit', 'backfill'\)\)/);
    expect(code).toContain("'backfill'");
  });

  it("branches on TG_OP and fires on insert or update without a column list", () => {
    expect(code).toContain("TG_OP = 'INSERT'");
    expect(code).toContain("TG_OP = 'UPDATE'");
    expect(code).toMatch(/before insert or update on public\.accuracy_item_masters/);
    expect(code).toMatch(/after insert or update on public\.accuracy_item_masters/);
    expect(code).not.toMatch(/update of/i);
    expect(code).toContain("on conflict (item_id, version) do nothing");
  });

  it("guards content and only allows source upload to edit", () => {
    expect(code).toMatch(/before update on public\.accuracy_master_versions/);
    expect(code).toContain("new.master_json is distinct from old.master_json");
    expect(code).toContain("old.source = 'upload' and new.source = 'edit'");
  });

  it("has a verify file with the rolled-back upsert self-test", () => {
    expect(verify).toContain("accuracy_master_versions");
    expect(verify).toMatch(/on conflict \(item_id\) do update/);
    expect(verify.trim()).toMatch(/rollback;$/);
    expect(verify.indexOf("begin;")).toBeLessThan(verify.indexOf("on conflict (item_id)"));
  });
});
