import { describe, expect, it } from "vitest";
import { archiveCutoffIso } from "./archive-cutoff";
import { isArchived } from "./archive";
import { addDays, sydneyDay, sydneyToday } from "./dailyBreakdown";

/** An instant that falls on the given Sydney calendar day at the given local hour (UTC+10 or UTC+11). */
function instantOnSydneyDay(ymd: string, hour: number, minute = 0): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  for (const off of [10, 11]) {
    const t = new Date(Date.UTC(y, m - 1, d, hour - off, minute));
    if (sydneyDay(t.toISOString()) === ymd) {
      const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Australia/Sydney", hour: "2-digit", minute: "2-digit", hour12: false }).format(t);
      if (parts === `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`) return t;
    }
  }
  throw new Error(`no instant for ${ymd} ${hour}:${minute}`);
}

const NOWS = [
  new Date("2026-05-20T03:00:00Z"),
  new Date("2026-04-10T12:00:00Z"), // just after the April change back to UTC+10
  new Date("2026-04-02T12:00:00Z"), // cutoff day is still in daylight time
  new Date("2026-10-12T06:00:00Z"), // around the October change to UTC+11
  new Date("2026-10-25T20:30:00Z"),
];

describe("archiveCutoffIso", () => {
  for (const now of NOWS) {
    it(`matches isArchived for ages 13 to 16 days at ${now.toISOString()}`, () => {
      const cutoff = archiveCutoffIso(now);
      for (const age of [13, 14, 15, 16]) {
        const day = addDays(sydneyToday(now), -age);
        for (const [h, m] of [[0, 0], [12, 30], [23, 59]]) {
          const created = instantOnSydneyDay(day, h, m).toISOString();
          expect(created >= cutoff, `${age} days, ${h}:${m}`).toBe(!isArchived({ created_at: created }, now));
        }
      }
    });
  }
  it("keeps 14 days and drops 15 days", () => {
    const now = new Date("2026-05-20T03:00:00Z");
    const cutoff = archiveCutoffIso(now);
    const d14 = instantOnSydneyDay(addDays(sydneyToday(now), -14), 0, 0).toISOString();
    const d15 = instantOnSydneyDay(addDays(sydneyToday(now), -15), 23, 59).toISOString();
    expect(d14 >= cutoff).toBe(true);
    expect(d15 >= cutoff).toBe(false);
  });
  it("starts exactly at Sydney midnight", () => {
    for (const now of NOWS) {
      const cutoff = archiveCutoffIso(now);
      const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Australia/Sydney", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(cutoff));
      expect(p).toBe("00:00");
    }
  });
});