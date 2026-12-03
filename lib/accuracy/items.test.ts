import { describe, expect, it } from "vitest";
import { cleanItemInput, ITEM_STATUS_LABEL, itemStatus, statScopeFor } from "./items";

const R = "11111111-1111-4111-8111-111111111111";
const C = "22222222-2222-4222-8222-222222222222";

describe("cleanItemInput", () => {
  it("accepts a specific stat check with round and category", () => {
    const r = cleanItemInput(
      { kind: "specific_stats", title: " Scoring ", round_id: R, category_id: C, video_url: "https://x.test/a.mp4" },
      R
    );
    expect(r).toEqual({
      ok: true,
      fields: { kind: "specific_stats", title: "Scoring", round_id: R, category_id: C, video_url: "https://x.test/a.mp4" },
    });
  });
  it("rejects an unknown kind and a blank title", () => {
    expect(cleanItemInput({ kind: "nope", title: "a" }, null).ok).toBe(false);
    expect(cleanItemInput({ kind: "practice", title: "  " }, null).ok).toBe(false);
  });
  it("specific stats needs round and category", () => {
    expect(cleanItemInput({ kind: "specific_stats", title: "a" }, null).ok).toBe(false);
    expect(cleanItemInput({ kind: "specific_stats", title: "a", round_id: R }, null).ok).toBe(false);
  });
  it("rejects a category from another round", () => {
    const r = cleanItemInput({ kind: "specific_stats", title: "a", round_id: R, category_id: C }, "other");
    expect(r.ok).toBe(false);
  });
  it("golden and practice clear round and category", () => {
    for (const kind of ["golden_accuracy", "practice"]) {
      const r = cleanItemInput({ kind, title: "g", round_id: R, category_id: C }, R);
      expect(r).toMatchObject({ ok: true, fields: { round_id: null, category_id: null, video_url: null } });
    }
  });
  it("validates the video URL", () => {
    expect(cleanItemInput({ kind: "practice", title: "a", video_url: "ftp://x" }, null).ok).toBe(false);
    expect(cleanItemInput({ kind: "practice", title: "a", video_url: "" }, null)).toMatchObject({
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
