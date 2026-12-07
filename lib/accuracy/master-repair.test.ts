import { describe, expect, it } from "vitest";
import { canRepairVersion } from "./master-repair";

const now = new Date("2026-05-01T10:00:00Z");
const row = (over: Partial<{ version: number; source: string; created_at: string }> = {}) => ({
  version: 7,
  source: "upload",
  created_at: "2026-05-01T09:55:00Z",
  ...over,
});

describe("canRepairVersion", () => {
  it("applies for the current version, source upload, under 10 minutes", () => {
    expect(canRepairVersion({ currentVersion: 7, repairVersion: 7, versionRow: row(), now })).toBe(true);
  });
  it("rejects a version that is not the current one", () => {
    expect(canRepairVersion({ currentVersion: 8, repairVersion: 7, versionRow: row(), now })).toBe(false);
  });
  it("rejects a version row that is already edit or backfill", () => {
    expect(canRepairVersion({ currentVersion: 7, repairVersion: 7, versionRow: row({ source: "edit" }), now })).toBe(false);
    expect(canRepairVersion({ currentVersion: 7, repairVersion: 7, versionRow: row({ source: "backfill" }), now })).toBe(false);
  });
  it("rejects an upload version older than 10 minutes", () => {
    expect(
      canRepairVersion({ currentVersion: 7, repairVersion: 7, versionRow: row({ created_at: "2026-05-01T09:49:00Z" }), now })
    ).toBe(false);
  });
  it("rejects a missing version row", () => {
    expect(canRepairVersion({ currentVersion: 7, repairVersion: 7, versionRow: null, now })).toBe(false);
  });
});