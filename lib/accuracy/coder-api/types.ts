// Shapes returned by the Premier Data Coder read-only API (GET /api/external/...).

export type CoderFixture = {
  uid: number;
  competitionId: number;
  competitionName: string;
  sport: string;
  round: string | null;
  /** dd/mm/yyyy */
  date: string;
  /** HH:MM */
  time: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number | null;
  awayScore: number | null;
  eventCount: number;
  sessionCount: number;
};

export type CoderEvent = {
  id: string;
  /** Soccer half or AFL quarter (1-based). */
  half: number;
  /** Seconds. Continuous across periods for soccer fixtures seen so far. */
  clock: number;
  eventId: string;
  label: string | null;
  team: "home" | "away" | "unknown";
  playerNumber: number | null;
  playerName: string | null;
  outcome: string | null;
  x: number | null;
  y: number | null;
  zone?: string | null;
};

export type CoderSessionInfo = {
  id: string;
  name?: string;
  kind?: string;
  official?: boolean;
  eventCount?: number;
};

export type CoderEventsPage = {
  fixtureUid: number;
  session: CoderSessionInfo;
  total: number;
  offset: number;
  limit: number;
  events: CoderEvent[];
};

export type CoderEventsAll = {
  fixtureUid: number;
  session: CoderSessionInfo;
  total: number;
  events: CoderEvent[];
};

export const CODER_SPORTS = ["Soccer", "Australian Rules Football"] as const;
