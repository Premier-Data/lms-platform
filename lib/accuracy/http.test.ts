// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readJson } from "./http";
const req = (body: string) => new Request("http://x.test/", { method: "POST", body });
describe("readJson", () => {
  it("parses an object within the limit", async () => {
    expect(await readJson(req('{"a":1}'), 100)).toEqual({ a: 1 });
  });
  it("measures the limit in UTF-8 bytes, not UTF-16 units", async () => {
    // 40 characters of 3 bytes each: 120 bytes of content, over a 100 byte limit.
    const body = JSON.stringify({ t: "€".repeat(40) });
    expect(body.length).toBeLessThan(100);
    expect(await readJson(req(body), 100)).toBeNull();
    expect(await readJson(req(body), 200)).not.toBeNull();
  });
});
