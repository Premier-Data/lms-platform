// Shim: fixture reports belong to the hidden upload row.
import { NotSupportedInLms } from "./http";

/** Shape the page reads from a fixture report. */
export type FixtureReport = {
  allStatistics?: unknown[];
  allParticipants?: { playerUid?: number | null; playerNumber?: number | null }[];
  homeTeamName?: string;
  awayTeamName?: string;
};

export async function fetchFixtureReport(..._args: unknown[]): Promise<FixtureReport> {
  throw new NotSupportedInLms("Loading a fixture report");
}
