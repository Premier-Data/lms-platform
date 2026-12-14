import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AFL_STATS, SOCCER_STATS } from "./stat-catalog";

const dir = join(process.cwd(), "supabase/migrations");
const strip = (s: string) =>
  s
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");
const code = strip(readFileSync(join(dir, "008_accuracy_sports_templates.sql"), "utf8"));
const verify = strip(readFileSync(join(dir, "008_verify.sql"), "utf8"));

describe("migration 008", () => {
  it("runs in one transaction", () => {
    expect(code).toMatch(/^\s*begin;/);
    expect(code.trim()).toMatch(/commit;$/);
  });

  it("checks that 007 ran before changing anything", () => {
    const guard = code.indexOf("to_regclass('public.accuracy_stat_categories')");
    const firstRaise = code.indexOf("raise exception");
    const firstWrite = code.search(/\b(alter table|insert into|delete from|update public)\b/);
    expect(guard).toBeGreaterThan(-1);
    expect(firstRaise).toBeGreaterThan(guard);
    expect(firstWrite).toBeGreaterThan(firstRaise);
    expect(code).toContain("008 aborted: run 007 first");
  });

  it("is idempotent: every create and add column is guarded", () => {
    for (const m of code.matchAll(/create\s+(?:unique\s+)?(table|index)\s+(?!if not exists)/gi)) {
      throw new Error(`unguarded create ${m[1]}`);
    }
    for (const m of code.matchAll(/add\s+column\s+(?!if not exists)/gi)) {
      throw new Error(`unguarded add column ${m[0]}`);
    }
    expect(code).toContain("where not exists (select 1 from public.accuracy_sports");
    expect(code).toMatch(/pg_constraint where conname = 'accuracy_stat_categories_id_sport_key'/);
    expect(code).toMatch(/pg_constraint where conname = 'accuracy_items_category_sport_fk'/);
  });

  it("drops no table or column and never truncates", () => {
    expect(code).not.toMatch(/drop\s+(table|column)/i);
    expect(code).not.toMatch(/\btruncate\b/i);
    expect(code).not.toMatch(/\bcascade\b\s*;/i);
  });

  it("deletes only duplicate templates, after the guard that no item uses them", () => {
    const deletes = [...code.matchAll(/delete\s+from\s+([\w.]+)/gi)];
    expect(deletes).toHaveLength(1);
    expect(deletes[0][1]).toBe("public.accuracy_stat_categories");
    const guard = code.indexOf("raise exception '008 aborted: items still use duplicate template");
    expect(guard).toBeGreaterThan(-1);
    expect(deletes[0].index!).toBeGreaterThan(guard);
    expect(code.indexOf("update public.accuracy_items set category_id = dup.canonical_id")).toBeLessThan(guard);
  });

  it("guards before each NOT NULL", () => {
    const c = code.indexOf("raise exception '008 aborted: some categories have no sport'");
    const cNotNull = code.indexOf("alter table public.accuracy_stat_categories alter column sport_id set not null");
    const d = code.indexOf("raise exception '008 aborted: some items have no sport'");
    const dNotNull = code.indexOf("alter table public.accuracy_items alter column sport_id set not null");
    expect(c).toBeGreaterThan(-1);
    expect(cNotNull).toBeGreaterThan(c);
    expect(d).toBeGreaterThan(-1);
    expect(dNotNull).toBeGreaterThan(d);
  });

  it("keeps the old round link before clearing it", () => {
    const save = code.indexOf("set legacy_round_id = round_id");
    const drop = code.indexOf("alter column round_id drop not null");
    const clear = code.indexOf("set round_id = null");
    expect(save).toBeGreaterThan(-1);
    expect(drop).toBeGreaterThan(save);
    expect(clear).toBeGreaterThan(drop);
  });

  it("backfills only rows without a sport", () => {
    expect(code).toContain("where sport_id is null");
    expect(code).toContain("where i.sport_id is null");
  });

  it("enables RLS on both new tables with SELECT policies only", () => {
    expect(code).toContain("alter table public.accuracy_sports enable row level security;");
    expect(code).toContain("alter table public.accuracy_sport_stats enable row level security;");
    const creates = [...code.matchAll(/create policy "([^"]+)"[\s\S]*?for (\w+)/gi)];
    expect(creates.map((m) => [m[1], m[2].toLowerCase()])).toEqual([
      ["accuracy_sports select", "select"],
      ["accuracy_sport_stats select", "select"],
    ]);
    for (const [, name] of creates) expect(code).toContain(`drop policy if exists "${name}"`);
    expect(code).not.toMatch(/for\s+(insert|update|delete|all)/i);
  });

  it("leaves the JSON tables and the 007 policies alone", () => {
    // The masters are only read, to tell soccer from Aussie Rules.
    expect(code).not.toMatch(/(alter table|update|insert into|delete from)\s+public\.accuracy_(item_masters|result_files)/);
    expect(code).not.toMatch(/policy "[^"]*" on public\.accuracy_(item_masters|result_files)/);
    expect(code).not.toMatch(/policy "accuracy_(items|rounds|results|stat_categories) select"/);
  });

  it("seeds exactly the stat lists in code", () => {
    const rows = [...code.matchAll(/^\s+\('(aussie_rules|soccer)', '((?:[^']|'')*)', '((?:[^']|'')*)', '((?:[^']|'')*)'\),?$/gm)].map(
      (m) => ({ sport: m[1], code: m[2].replace(/''/g, "'"), name: m[3].replace(/''/g, "'"), group: m[4].replace(/''/g, "'") })
    );
    const pick = (sport: string) => rows.filter((r) => r.sport === sport).map(({ code, name, group }) => ({ code, name, group }));
    expect(pick("aussie_rules")).toEqual(AFL_STATS.map((s) => ({ ...s })));
    // 015 moves the four duel stats from General Play to Other; 008 itself is unchanged.
    const MOVED_BY_015 = ["AerialWin", "AerialLoss", "GroundDuelWin", "GroundDuelLoss"];
    expect(pick("soccer")).toEqual(
      SOCCER_STATS.map((s) => ({ ...s, group: MOVED_BY_015.includes(s.code) ? "General Play" : s.group }))
    );
  });

  it("seeds sports and matches legacy stats by code or name", () => {
    expect(code).toContain("('aussie_rules', 'Aussie Rules', 0)");
    expect(code).toContain("('soccer', 'Soccer', 1)");
    expect(code).toContain("lower(s.code) = lower(x) or lower(s.name) = lower(x)");
  });

  it("verify file is read-only", () => {
    expect(verify).not.toMatch(/^\s*(insert|update|delete|alter|drop|create|truncate)\b/im);
    expect(verify).toContain("accuracy_sports");
    expect(verify).toContain("accuracy_sport_stats");
  });
});