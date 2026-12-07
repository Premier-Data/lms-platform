// Shapes returned by the coding tool API (https://coding.premierdata.com.au).

export type SessionMeta = {
  id: string;
  matchSlug: string;
  userId: string;
  userName: string | null;
  /** "training", "stats" (the master session, user pd-stats) and others. */
  kind: string;
  official: boolean;
  updatedAt: string;
  eventCount: number;
};

export type ApiEvent = {
  id: string;
  half: number;
  /** Seconds since the start of the video. */
  clock: number;
  eventId: string;
  eventLabel: string;
  outcome?: string;
  playerNumber?: number;
  playerName?: string;
  team: "home" | "away";
  x: number;
  y: number;
};

export type ApiPlayer = {
  number: number;
  name: string;
  position?: string;
  playing?: boolean;
};

export type ApiSession = {
  session: SessionMeta & {
    matchId?: string;
    matchTitle?: string;
    name?: string;
    half?: number;
    clock?: number;
    createdAt?: string;
  };
  homeTeam: string;
  awayTeam: string;
  homePlayers: ApiPlayer[];
  awayPlayers: ApiPlayer[];
  events: ApiEvent[];
  formations?: unknown;
};
