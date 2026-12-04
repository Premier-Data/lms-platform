import { describe, expect, it } from "vitest";
import { cleanStatCodes, cleanTemplateInput, resolveScope, type Template } from "./templates";
import { AFL_STATS, SOCCER_STATS } from "./stat-catalog";

const AFL = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SOCCER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const R1 = "11111111-1111-4111-8111-111111111111";
const R2 = "22222222-2222-4222-8222-222222222222";

const aflScoring: Template = {
  id: "t-afl-scoring",
  sport_id: AFL,
  name: "Scoring",
  stat_codes: ["Goal", "behind", "setshot"],
};
const soccerScoring: Template = {
  id: "t-soccer-scoring",
  sport_id: SOCCER,
  name: "Scoring",
  stat_codes: ["Goal", "ShotOffTarget", "ShotSaved"],
};

const item = (round: string, template: Template) => ({
  kind: "specific_stats" as const,
  sport_id: template.sport_id,
  category_id: template.id,
  round_id: round,
});

describe("resolveScope", () => {
  const templates = [aflScoring, soccerScoring];

  it("Round 1 and Round 2 Scoring resolve to the same Aussie Rules stat set", () => {
    const a = resolveScope(item(R1, aflScoring), templates);
    const b = resolveScope(item(R2, aflScoring), templates);
    expect(a).toEqual({ ok: true, codes: ["Goal", "behind", "setshot"], templateId: "t-afl-scoring" });
    expect(b).toEqual(a);
  });

  it("Soccer Scoring resolves to its own set", () => {
    const s = resolveScope(item(R1, soccerScoring), templates);
    expect(s).toEqual({ ok: true, codes: ["Goal", "ShotOffTarget", "ShotSaved"], templateId: "t-soccer-scoring" });
    expect(s).not.toEqual(resolveScope(item(R1, aflScoring), templates));
  });

  it("editing the template changes the scope of every round", () => {
    const edited = [{ ...aflScoring, stat_codes: ["Goal"] }, soccerScoring];
    for (const round of [R1, R2]) {
      expect(resolveScope(item(round, aflScoring), edited)).toMatchObject({ ok: true, codes: ["Goal"] });
    }
  });

  it("rejects a template of another sport and a missing template", () => {
    expect(resolveScope({ ...item(R1, aflScoring), sport_id: SOCCER }, templates).ok).toBe(false);
    expect(resolveScope({ ...item(R1, aflScoring), category_id: "gone" }, templates).ok).toBe(false);
    expect(resolveScope({ ...item(R1, aflScoring), sport_id: null }, templates).ok).toBe(false);
  });

  it("golden and practice grade all stats", () => {
    for (const kind of ["golden_accuracy", "practice"] as const) {
      expect(resolveScope({ kind, sport_id: AFL, category_id: null }, templates)).toEqual({
        ok: true,
        codes: [],
        templateId: null,
      });
    }
  });

  it("an empty template means all stats", () => {
    const empty = { ...aflScoring, stat_codes: [] };
    expect(resolveScope(item(R1, empty), [empty])).toEqual({ ok: true, codes: [], templateId: empty.id });
  });
});

describe("cleanTemplateInput", () => {
  const codes = AFL_STATS.map((s) => s.code);

  it("trims the name and stores codes in catalog casing without duplicates", () => {
    const r = cleanTemplateInput({ name: " Scoring ", stat_codes: ["goal", "GOAL", " behind "] }, codes);
    expect(r).toEqual({ ok: true, value: { name: "Scoring", stat_codes: ["Goal", "behind"] } });
  });

  it("rejects unknown codes and blank names", () => {
    expect(cleanTemplateInput({ name: "x", stat_codes: ["ShortPassEffective"] }, codes)).toEqual({
      ok: false,
      error: "Unknown stat: ShortPassEffective",
    });
    expect(cleanTemplateInput({ name: "  " }, codes).ok).toBe(false);
  });

  it("a code of one sport is not valid in the other", () => {
    const soccerCodes = SOCCER_STATS.map((s) => s.code);
    expect(cleanStatCodes(["kickeffective"], soccerCodes).ok).toBe(false);
    expect(cleanStatCodes(["Carry"], soccerCodes)).toEqual({ ok: true, codes: ["Carry"] });
  });
});