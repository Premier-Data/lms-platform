// @vitest-environment node
// The Coder API client over a mocked fetch. Recorded-shape responses, a made-up key, no network.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkDateWindow,
  CoderApiError,
  getAllEvents,
  getFixture,
  listFixtures,
  resetThrottleForTests,
} from "./client";
import type { CoderEvent } from "./types";

const KEY = "test-key-not-a-real-key-1234567890";
const BASE = "https://coder.example.test";

const ev = (n: number): CoderEvent => ({
  id: `e${n}`,
  half: 1,
  clock: n,
  eventId: "pass",
  label: "Pass",
  team: "home",
  playerNumber: 4,
  playerName: "A Player",
  outcome: null,
  x: 10,
  y: 20,
  zone: null,
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  resetThrottleForTests();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("CODER_API_BASE_URL", `${BASE}/`);
  vi.stubEnv("CODER_API_KEY", KEY);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const failure = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as CoderApiError;
  }
  throw new Error("expected a failure");
};

describe("date window", () => {
  it("accepts 31 days, rejects 32, reversed, equal and badly written dates", () => {
    expect(checkDateWindow("2026-01-01", "2026-02-01")).toBeNull();
    expect(checkDateWindow("2026-01-01", "2026-02-02")).toMatch(/at most 31 days/);
    expect(checkDateWindow("2026-02-01", "2026-01-01")).toMatch(/after the start/);
    expect(checkDateWindow("2026-01-01", "2026-01-01")).toMatch(/after the start/);
    expect(checkDateWindow("01/01/2026", "2026-01-05")).toMatch(/YYYY-MM-DD/);
    expect(checkDateWindow("2026-02-30", "2026-03-05")).toMatch(/YYYY-MM-DD/);
  });

  it("listFixtures validates before calling the API", async () => {
    const e = await failure(listFixtures({ from: "2026-01-01", to: "2026-03-01" }));
    expect(e.code).toBe("invalid_input");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("requests", () => {
  it("sends the key as a bearer header to /api/external and lists fixtures", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { fixtures: [{ uid: 35380 }] }));
    const out = await listFixtures({ from: "2026-01-01", to: "2026-01-08", sport: "Soccer" });
    expect(out).toEqual([{ uid: 35380 }]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${BASE}/api/external/fixtures?from=2026-01-01&to=2026-01-08&sport=Soccer`);
    expect(init.headers.Authorization).toBe(`Bearer ${KEY}`);
  });

  it("gets one fixture", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { fixture: { uid: 7, competitionId: 815 } }));
    expect(await getFixture(7)).toMatchObject({ uid: 7, competitionId: 815 });
    expect(fetchMock.mock.calls[0][0]).toBe(`${BASE}/api/external/fixtures/7`);
  });

  it("rejects a bad fixture id without calling the API", async () => {
    expect((await failure(getFixture(0))).code).toBe("invalid_input");
    expect((await failure(getAllEvents(1.5))).code).toBe("invalid_input");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("getAllEvents paging", () => {
  const page = (offset: number, count: number, total: number, sessionId = "s1") =>
    json(200, {
      fixtureUid: 9,
      session: { id: sessionId, name: "Teamtrack", kind: "stats", official: false, eventCount: total },
      total,
      offset,
      limit: 1000,
      events: Array.from({ length: count }, (_, i) => ev(offset + i)),
    });

  it("pages over 3 requests until the offset reaches total", async () => {
    fetchMock
      .mockResolvedValueOnce(page(0, 1000, 2500))
      .mockResolvedValueOnce(page(1000, 1000, 2500))
      .mockResolvedValueOnce(page(2000, 500, 2500));
    const all = await getAllEvents(9);
    expect(all.events).toHaveLength(2500);
    expect(all.total).toBe(2500);
    expect(all.session.id).toBe("s1");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const urls = fetchMock.mock.calls.map((c) => c[0] as string);
    expect(urls[1]).toContain("/fixtures/9/events?offset=1000&limit=1000");
    expect(urls[2]).toContain("offset=2000");
  });

  it("makes one request for a small fixture and handles zero events", async () => {
    fetchMock.mockResolvedValueOnce(page(0, 152, 152));
    expect((await getAllEvents(9)).events).toHaveLength(152);
    fetchMock.mockResolvedValueOnce(page(0, 0, 0));
    expect((await getAllEvents(9)).events).toHaveLength(0);
  });

  it("fails when a page is empty before total, or the session changes", async () => {
    fetchMock.mockResolvedValueOnce(page(0, 1000, 2000)).mockResolvedValueOnce(page(1000, 0, 2000));
    expect((await failure(getAllEvents(9))).code).toBe("bad_response");
    fetchMock.mockResolvedValueOnce(page(0, 1000, 2000)).mockResolvedValueOnce(page(1000, 1000, 2000, "other"));
    expect((await failure(getAllEvents(9))).message).toMatch(/changed session/);
  });
});

describe("errors", () => {
  it("401 says the key was rejected and never contains the key", async () => {
    fetchMock.mockResolvedValueOnce(json(401, { error: `Invalid key ${KEY}` }));
    const e = await failure(getFixture(1));
    expect(e.code).toBe("unauthorized");
    expect(e.status).toBe(401);
    expect(e.message).not.toContain(KEY);
  });

  it("400 carries the API message with the key scrubbed", async () => {
    fetchMock.mockResolvedValueOnce(json(400, { error: `bad dates ${KEY}` }));
    const e = await failure(getFixture(1));
    expect(e.code).toBe("bad_request");
    expect(e.message).toContain("bad dates");
    expect(e.message).not.toContain(KEY);
  });

  it("404 and 429 have clear messages", async () => {
    fetchMock.mockResolvedValueOnce(json(404, { error: "Not found" }));
    expect(await failure(getFixture(1))).toMatchObject({ code: "not_found", message: expect.stringMatching(/no such fixture/) });
    fetchMock.mockResolvedValueOnce(json(429, { error: "Too many" }));
    expect(await failure(getFixture(1))).toMatchObject({ code: "rate_limited", message: expect.stringMatching(/rate limit/) });
  });

  it("network failure and invalid JSON", async () => {
    fetchMock.mockRejectedValueOnce(new Error(`connect failed with ${KEY}`));
    const net = await failure(getFixture(1));
    expect(net.code).toBe("network");
    expect(net.message).not.toContain(KEY);
    fetchMock.mockResolvedValueOnce(new Response("<html>", { status: 200 }));
    expect((await failure(getFixture(1))).code).toBe("bad_response");
  });

  it("reports missing or insecure configuration without a request", async () => {
    vi.stubEnv("CODER_API_KEY", "");
    expect(await failure(getFixture(1))).toMatchObject({ code: "not_configured", message: expect.stringContaining("CODER_API_KEY") });
    vi.stubEnv("CODER_API_KEY", KEY);
    vi.stubEnv("CODER_API_BASE_URL", "");
    expect((await failure(getFixture(1))).message).toContain("CODER_API_BASE_URL");
    vi.stubEnv("CODER_API_BASE_URL", "http://coder.example.test");
    expect((await failure(getFixture(1))).message).toContain("https://");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
