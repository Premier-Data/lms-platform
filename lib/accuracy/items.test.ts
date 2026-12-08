import { describe, expect, it } from "vitest";
import { cleanItemInput, ITEM_STATUS_LABEL, itemStatus, statScopeFor } from "./items";

const R = "11111111-1111-4111-8111-111111111111";
const C = "22222222-2222-4222-8222-222222222222";
const S = "33333333-3333-4333-8333-333333333333";
const S2 = "44444444-4444-4444-8444-444444444444";

describe("cleanItemInput", () => {
  it("accepts a specific stat check with round and category", () => {
    const r = cleanItemInput(
      { kind: "specific_stats", sport_id: S, title: " Scoring ", round_id: R, category_id: C, video_url: "https://x.test/a.mp4" },
      { sport_id: S }
    );
    expect(r).toEqual({
      ok: true,
      fields: { kind: "specific_stats", sport_id: S, title: "Scoring", round_id: R, category_id: C, video_url: "https://x.test/a.mp4" },
    });
  });
  it("rejects an unknown kind and a blank title", () => {
    expect(cleanItemInput({ kind: "nope", sport_id: S, title: "a" }, null).ok).toBe(false);
    expect(cleanItemInput({ kind: "practice", sport_id: S, title: "  " }, null).ok).toBe(false);
  });
  it("specific stats needs round and category", () => {
    expect(cleanItemInput({ kind: "specific_stats", sport_id: S, title: "a" }, null).ok).toBe(false);
    expect(cleanItemInput({ kind: "specific_stats", sport_id: S, title: "a", round_id: R }, null).ok).toBe(false);
  });
  it("rejects a category template from another sport", () => {
    const r = cleanItemInput({ kind: "specific_stats", sport_id: S, title: "a", round_id: R, category_id: C }, { sport_id: S2 });
    expect(r.ok).toBe(false);
  });
  it("requires a sport for every kind", () => {
    expect(cleanItemInput({ kind: "practice", title: "a" }, null).ok).toBe(false);
    expect(cleanItemInput({ kind: "practice", sport_id: "nope", title: "a" }, null).ok).toBe(false);
    expect(cleanItemInput({ kind: "practice", sport_id: S, title: "a" }, null)).toMatchObject({
      ok: true,
      fields: { sport_id: S },
    });
  });
  it("golden and practice clear round and category", () => {
    for (const kind of ["golden_accuracy", "practice"]) {
      const r = cleanItemInput({ kind, sport_id: S, title: "g", round_id: R, category_id: C }, { sport_id: S });
      expect(r).toMatchObject({ ok: true, fields: { round_id: null, category_id: null, video_url: null } });
    }
  });
  it("validates the video URL", () => {
    expect(cleanItemInput({ kind: "practice", sport_id: S, title: "a", video_url: "ftp://x" }, null).ok).toBe(false);
    expect(cleanItemInput({ kind: "practice", sport_id: S, title: "a", video_url: "" }, null)).toMatchObject({
      ok: true,
      fields: { video_url: null },
    });
  });
});

describe("item status and scope", () => {
  it("labels status", () => {
    expect(itemStatus(false)).toBe("no_master");
    expect(itemStatus(true)).toBe("ready");
    expect(ITEM_STATUS_LABEL.no_master).toBe("No master JSON yet");
    expect(ITEM_STATUS_LABEL.ready).toBe("Ready");
  });
  it("scopes stats only for specific stat checks", () => {
    expect(statScopeFor("specific_stats", ["Shots", "Goals"])).toEqual(["Shots", "Goals"]);
    expect(statScopeFor("specific_stats", null)).toEqual([]);
    expect(statScopeFor("golden_accuracy", ["Shots"])).toEqual([]);
    expect(statScopeFor("practice", ["Shots"])).toEqual([]);
  });
});

describe("cleanItemInput match_slug", () => {
  const base = { kind: "practice", sport_id: S, title: "g" };
  it("omits the field when the key is absent", () => {
    const r = cleanItemInput(base, null);
    expect(r.ok && "match_slug" in r.fields).toBe(false);
  });
  it("accepts a valid slug and trims it", () => {
    expect(cleanItemInput({ ...base, match_slug: " pd-815-32797 " }, null)).toMatchObject({
      ok: true,
      fields: { match_slug: "pd-815-32797" },
    });
  });
  it("turns empty or null into null", () => {
    expect(cleanItemInput({ ...base, match_slug: "" }, null)).toMatchObject({ ok: true, fields: { match_slug: null } });
    expect(cleanItemInput({ ...base, match_slug: null }, null)).toMatchObject({ ok: true, fields: { match_slug: null } });
  });
  it("rejects a malformed slug", () => {
    for (const bad of ["815-32797", "pd-815", "pd-a-b", "pd-1-2/x", 5]) {
      expect(cleanItemInput({ ...base, match_slug: bad }, null)).toEqual({
        ok: false,
        error: "Match slug must look like pd-815-32797",
      });
    }
  });
});

describe("cleanItemInput fixture_uid", () => {
  const base = { kind: "practice", sport_id: S, title: "g" };
  it("omits the field when the key is absent", () => {
    const r = cleanItemInput(base, null);
    expect(r.ok && "fixture_uid" in r.fields).toBe(false);
  });
  it("accepts a positive whole number or digit string", () => {
    expect(cleanItemInput({ ...base, fixture_uid: 35371 }, null)).toMatchObject({ ok: true, fields: { fixture_uid: 35371 } });
    expect(cleanItemInput({ ...base, fixture_uid: " 35371 " }, null)).toMatchObject({ ok: true, fields: { fixture_uid: 35371 } });
  });
  it("turns empty or null into null", () => {
    expect(cleanItemInput({ ...base, fixture_uid: "" }, null)).toMatchObject({ ok: true, fields: { fixture_uid: null } });
    expect(cleanItemInput({ ...base, fixture_uid: null }, null)).toMatchObject({ ok: true, fields: { fixture_uid: null } });
  });
  it("rejects zero, negatives, fractions and text", () => {
    for (const bad of [0, -3, 1.5, "abc", "12x", 3_000_000_000]) {
      expect(cleanItemInput({ ...base, fixture_uid: bad }, null)).toEqual({
        ok: false,
        error: "Fixture ID must be a positive whole number",
      });
    }
  });
});
