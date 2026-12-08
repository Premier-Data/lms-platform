import { describe, expect, it } from "vitest";
import { parseMasterJson } from "../master-json";
import { fixtureUidFromFileName } from "./file-name";
import { coderToExportJson } from "./to-export";
import type { CoderEvent } from "./types";

const fixture = { uid: 35380, homeTeam: "Home FC", awayTeam: "Away FC" };

const ev = (over: Partial<CoderEvent>): CoderEvent => ({
  id: "x",
  half: 1,
  clock: 100,
  eventId: "pass",
  label: "Pass",
  team: "home",
  playerNumber: 7,
  playerName: "Sam Seven",
  outcome: null,
  x: 10,
  y: 20,
  zone: null,
  ...over,
});

const convert = (events: CoderEvent[]) => coderToExportJson({ fixture, sessionId: "sess-1", events });
type Row = { relativeTime: number; quarter: number; statTypeCode: string; teamUid: number; playerUid: number };
const rows = (json: string) => (JSON.parse(json) as { allStatistics: Row[] }).allStatistics;

describe("coderToExportJson", () => {
  it("shifts times 5 s earlier (never below 0) and keeps half as quarter", () => {
    const r = convert([ev({ clock: 102.4 }), ev({ clock: 3 }), ev({ clock: 5000, half: 2, team: "away", playerNumber: 9 })]);
    if (!r.ok) throw new Error(r.message);
    expect(rows(r.json).map((x) => [x.quarter, x.relativeTime])).toEqual([
      [1, 97],
      [1, 0],
      [2, 4995],
    ]);
    expect(rows(r.json)[2]).toMatchObject({ teamUid: 2, playerUid: 2009 });
    expect(r.info.periods).toEqual([
      { period: 1, events: 2, offset: 0 },
      { period: 2, events: 1, offset: 0 },
    ]);
  });

  it("adds no offset when the clock is continuous across halves", () => {
    const r = convert([ev({ clock: 3489 }), ev({ clock: 4382, half: 2 })]);
    if (!r.ok) throw new Error(r.message);
    expect(r.info.periods.map((p) => p.offset)).toEqual([0, 0]);
    expect(rows(r.json).map((x) => x.relativeTime)).toEqual([3484, 4377]);
  });

  it("adds the previous period's end when a later period restarts its clock", () => {
    const r = convert([
      ev({ clock: 10 }),
      ev({ clock: 2700 }),
      ev({ clock: 5, half: 2 }),
      ev({ clock: 40, half: 2 }),
    ]);
    if (!r.ok) throw new Error(r.message);
    expect(r.info.periods.map((p) => p.offset)).toEqual([0, 2700]);
    expect(rows(r.json).map((x) => x.relativeTime)).toEqual([5, 2695, 2700, 2735]);
  });

  it("skips ignored events and counts unknown-team events", () => {
    const r = convert([
      ev({}),
      ev({ eventId: "substitute", label: "Substitute" }),
      ev({ eventId: "start-half", label: "Start" }),
      ev({ team: "unknown" }),
    ]);
    if (!r.ok) throw new Error(r.message);
    expect(r.info.events).toBe(1);
    expect(r.info.skippedUnknownTeam).toBe(1);
  });

  it("maps a header shot to two rows and counts by stat code", () => {
    const r = convert([ev({ eventId: "header-shot", outcome: "Saved", label: "Header Shot" })]);
    if (!r.ok) throw new Error(r.message);
    expect(r.info.byCode).toEqual({ Header: 1, ShotSaved: 1 });
  });

  it("fails naming an unknown stat combination", () => {
    const r = convert([ev({ eventId: "wombat", label: "Wombat Kick", outcome: "Lost" }), ev({})]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.message).toContain("Wombat Kick / Lost (x1)");
  });

  it("produces a report parseMasterJson accepts, with the XML window marker on", () => {
    const r = convert([ev({}), ev({ eventId: "tackle", outcome: "Successful", label: "Tackle", clock: 130 })]);
    if (!r.ok) throw new Error(r.message);
    const parsed = parseMasterJson(r.json, "soccer", { xmlWindow: true });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.eventCount).toBe(2);
    expect(parsed.json).toContain("__lms_xml_window");
    expect(parsed.statsFound.map((s) => s.code)).toEqual(["Pass", "TackleEffective"]);
    const report = JSON.parse(r.json);
    expect(report.homeTeamName).toBe("Home FC");
    expect(report.allParticipants).toHaveLength(1);
  });
});

describe("fixtureUidFromFileName", () => {
  it("reads the uid from a coder-api master file name only", () => {
    expect(fixtureUidFromFileName("coder-api:35380:abc-123")).toBe(35380);
    expect(fixtureUidFromFileName("api:abc")).toBeNull();
    expect(fixtureUidFromFileName("coder-api:0:abc")).toBeNull();
    expect(fixtureUidFromFileName(null)).toBeNull();
  });
});
