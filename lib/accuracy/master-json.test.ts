import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { hasXmlWindowMarker } from "./compare/grade";
import { parseMasterJson } from "./master-json";

const fixture = readFileSync(
  join(__dirname, "compare", "__fixtures__", "pd-819-34131-AI.json"),
  "utf8"
);

describe("parseMasterJson", () => {
  it("lists the stat labels of a real report", () => {
    const r = parseMasterJson(fixture);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.eventCount).toBe(2337);
      expect(r.stats).toContain("Carries");
      expect(r.stats).toContain("Short Passes Successful");
      expect(new Set(r.stats).size).toBe(r.stats.length);
    }
  });
  it("accepts a leading byte order mark", () => {
    expect(parseMasterJson("\uFEFF" + fixture).ok).toBe(true);
  });
  it("rejects non-JSON, broken JSON and reports without events", () => {
    expect(parseMasterJson("<xml/>").ok).toBe(false);
    expect(parseMasterJson("{oops").ok).toBe(false);
    expect(parseMasterJson('{"allStatistics":[]}').ok).toBe(false);
    expect(parseMasterJson("{}").ok).toBe(false);
  });

  it("lists stat codes for the given sport, markers left out", () => {
    const afl = readFileSync(join(__dirname, "compare", "__fixtures__", "afl-sample-trimmed.json"), "utf8");
    const r = parseMasterJson(afl, "aussie_rules");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.statsFound).toHaveLength(56);
      expect(r.statsFound.map((s) => s.code)).not.toContain("centrebounce");
      expect(r.statsFound.map((s) => s.code)).toContain("kickeffective");
    }
  });

  it("returns codes the catalog does not know, so they can be added", () => {
    const raw = JSON.stringify({
      allStatistics: [{ uid: 1, relativeTime: 5, statTypeCode: "newcode", statTypeName: "New Thing" }],
    });
    const r = parseMasterJson(raw, "aussie_rules");
    expect(r.ok && r.statsFound).toEqual([{ code: "newcode", name: "New Thing", count: 1 }]);
  });

  it("without a sport the list of labels is unchanged", () => {
    const r = parseMasterJson(fixture);
    expect(r.ok && r.stats).toContain("Carries");
  });

  it("keeps the file as uploaded by default and sets or clears the XML window marker on request", () => {
    const plain = parseMasterJson(fixture);
    expect(plain.ok && hasXmlWindowMarker(plain.json)).toBe(false);
    const on = parseMasterJson(fixture, null, { xmlWindow: true });
    expect(on.ok && hasXmlWindowMarker(on.json)).toBe(true);
    if (on.ok) {
      expect(on.eventCount).toBe(2337);
      // An upload that carries the marker keeps it unless the admin says otherwise.
      const kept = parseMasterJson(on.json);
      expect(kept.ok && hasXmlWindowMarker(kept.json)).toBe(true);
      const off = parseMasterJson(on.json, null, { xmlWindow: false });
      expect(off.ok && hasXmlWindowMarker(off.json)).toBe(false);
    }
  });
});