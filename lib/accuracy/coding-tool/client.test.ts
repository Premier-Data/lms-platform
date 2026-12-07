import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  baseUrl,
  CodingToolError,
  getSession,
  isMatchSlug,
  isSessionId,
  isToolUserId,
  listSessions,
  STATS_USER_ID,
} from "./client";

const ID = "f2e966c7-7265-bdd4-2b2b-66b9e9d6f390";
const BASE = "https://coding.example.com";

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers });
}

describe("coding tool client", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("CODING_TOOL_BASE_URL", BASE);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("validates ids", () => {
    expect(isSessionId(ID)).toBe(true);
    expect(isSessionId("../x")).toBe(false);
    expect(isMatchSlug("pd-815-32797")).toBe(true);
    expect(isMatchSlug("pd-815")).toBe(false);
    expect(isToolUserId("pd-stats")).toBe(true);
    expect(isToolUserId("a/b")).toBe(false);
    expect(STATS_USER_ID).toBe("pd-stats");
  });

  it("never calls fetch for invalid ids", async () => {
    await expect(getSession("../etc/passwd")).rejects.toMatchObject({ code: "invalid_input" });
    await expect(listSessions({ matchSlug: "bad", userId: "u" })).rejects.toMatchObject({ code: "invalid_input" });
    await expect(listSessions({ matchSlug: "pd-1-2", userId: "a/b" })).rejects.toMatchObject({ code: "invalid_input" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("requests exactly baseUrl/api/sessions/<id>", async () => {
    fetchMock.mockResolvedValue(json({ session: { id: ID }, events: [] }));
    await getSession(ID);
    expect(fetchMock.mock.calls[0][0]).toBe(`${BASE}/api/sessions/${ID}`);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ cache: "no-store" });
  });

  it("strips a trailing slash from the base url", async () => {
    vi.stubEnv("CODING_TOOL_BASE_URL", `${BASE}/`);
    fetchMock.mockResolvedValue(json({ session: { id: ID }, events: [] }));
    await getSession(ID);
    expect(fetchMock.mock.calls[0][0]).toBe(`${BASE}/api/sessions/${ID}`);
  });

  it("lists sessions with an encoded query and unwraps { sessions }", async () => {
    fetchMock.mockResolvedValue(json({ sessions: [{ id: ID }], assignmentSide: null }));
    const out = await listSessions({ matchSlug: "pd-815-32797", userId: "pd-stats" });
    expect(out).toHaveLength(1);
    expect(fetchMock.mock.calls[0][0]).toBe(`${BASE}/api/sessions?matchSlug=pd-815-32797&userId=pd-stats`);
  });

  it("maps 404 to a readable error", async () => {
    fetchMock.mockResolvedValue(json({ error: "nope" }, 404));
    const err = await getSession(ID).catch((e) => e);
    expect(err).toBeInstanceOf(CodingToolError);
    expect(err.code).toBe("not_found");
    expect(err.message).toMatch(/no such session/i);
  });

  it("rejects other non-200 statuses with the status", async () => {
    fetchMock.mockResolvedValue(json({}, 500));
    await expect(getSession(ID)).rejects.toMatchObject({ code: "http", status: 500 });
  });

  it("rejects oversized and invalid bodies", async () => {
    fetchMock.mockResolvedValueOnce(json({}, 200, { "content-length": String(9 * 1024 * 1024) }));
    await expect(getSession(ID)).rejects.toMatchObject({ code: "too_large" });
    fetchMock.mockResolvedValueOnce(new Response("not json", { status: 200 }));
    await expect(getSession(ID)).rejects.toMatchObject({ code: "bad_response" });
    fetchMock.mockResolvedValueOnce(json({ hello: 1 }));
    await expect(getSession(ID)).rejects.toMatchObject({ code: "bad_response" });
  });

  it("maps a network failure", async () => {
    fetchMock.mockRejectedValue(new Error("boom"));
    await expect(getSession(ID)).rejects.toMatchObject({ code: "network" });
  });

  it("throws not_configured when the env is missing or not https", () => {
    vi.stubEnv("CODING_TOOL_BASE_URL", "");
    expect(() => baseUrl()).toThrow(/CODING_TOOL_BASE_URL is not set/);
    vi.stubEnv("CODING_TOOL_BASE_URL", "http://insecure.example.com");
    expect(() => baseUrl()).toThrow(/https/);
  });

  it("does not call fetch when not configured", async () => {
    vi.stubEnv("CODING_TOOL_BASE_URL", "");
    await expect(getSession(ID)).rejects.toMatchObject({ code: "not_configured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
