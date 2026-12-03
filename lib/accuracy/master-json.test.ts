import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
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
});
