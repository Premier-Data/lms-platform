import { describe, expect, it } from "vitest";
import { pickSession, pickStatsSession } from "./select-session";
import type { SessionMeta } from "./types";

const S = (id: string, o: Partial<SessionMeta> = {}): SessionMeta => ({
  id,
  matchSlug: "pd-1-2",
  userId: "u1",
  userName: null,
  kind: "training",
  official: false,
  updatedAt: "2026-01-01T00:00:00Z",
  eventCount: 10,
  ...o,
});
const opts = { userId: "u1", matchSlug: "pd-1-2" };

describe("pickSession", () => {
  it("one official wins over a newer unofficial", () => {
    const r = pickSession(
      [S("a", { official: true }), S("b", { updatedAt: "2026-02-01T00:00:00Z" })],
      opts
    );
    expect(r).toMatchObject({ ok: true, reason: "official" });
    if (r.ok) expect(r.session.id).toBe("a");
  });
  it("zero official gives the latest", () => {
    const r = pickSession([S("a"), S("b", { updatedAt: "2026-02-01T00:00:00Z" })], opts);
    expect(r).toMatchObject({ ok: true, reason: "latest" });
    if (r.ok) expect(r.session.id).toBe("b");
  });
  it("two official give the latest", () => {
    const r = pickSession(
      [
        S("a", { official: true, updatedAt: "2026-03-01T00:00:00Z" }),
        S("b", { official: true, updatedAt: "2026-02-01T00:00:00Z" }),
      ],
      opts
    );
    expect(r).toMatchObject({ ok: true, reason: "latest" });
    if (r.ok) expect(r.session.id).toBe("a");
  });
  it("breaks time ties by id", () => {
    const r = pickSession([S("b"), S("a")], opts);
    if (r.ok) expect(r.session.id).toBe("a");
  });
  it("only stats gives none", () => {
    expect(pickSession([S("s", { kind: "stats", userId: "pd-stats" })], opts)).toEqual({ ok: false, error: "none" });
    expect(pickSession([S("s", { kind: "stats" })], opts)).toEqual({ ok: false, error: "none" });
  });
  it("ignores other users and other matches", () => {
    expect(pickSession([S("x", { userId: "u2" }), S("y", { matchSlug: "pd-1-3" })], opts)).toEqual({
      ok: false,
      error: "none",
    });
  });
});

describe("pickStatsSession", () => {
  it("picks the stats session", () => {
    const r = pickStatsSession([S("t"), S("s", { kind: "stats", userId: "pd-stats" })]);
    if (r.ok) expect(r.session.id).toBe("s");
    else throw new Error("expected ok");
  });
  it("several stats sessions give the latest", () => {
    const m = { kind: "stats", userId: "pd-stats" };
    const r = pickStatsSession([S("s1", m), S("s2", { ...m, updatedAt: "2026-02-01T00:00:00Z" })]);
    if (r.ok) expect(r.session.id).toBe("s2");
    else throw new Error("expected ok");
  });
  it("none when absent", () => {
    expect(pickStatsSession([S("t")])).toEqual({ ok: false, error: "none" });
  });
});
