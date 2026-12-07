// Wire types shared by the check routes, the loaders and the page shims.
import type { CategoryBreakdown, TeamBreakdown } from "../compare/xml-compare";
import type { PayloadCategory, PayloadSport } from "./payload-map";

/** Mirrors the dashboard AccuracyCheck row, so the copied pages read it unchanged. */
export type CheckPayload = {
  /** The public check number. The copied pages call it id. */
  id: number;
  check_no: number;
  /** accuracy_results.id, used by the save and regrade routes. */
  result_id: string;
  step_id: string;
  item_id: string;
  created_at: string;
  analyst_name: string;
  master_analyst_name: string | null;
  match_label: string | null;
  file_name_master: string | null;
  file_name_analyst: string | null;
  tolerance: number | null;
  accuracy: number;
  master_total: number;
  analyst_total: number;
  exact: number;
  wrong_stat: number;
  wrong_player: number;
  wrong_team: number;
  missed: number;
  extra: number;
  avg_time_drift: number;
  category_breakdown: CategoryBreakdown[] | null;
  team_breakdown: TeamBreakdown[] | null;
  xml_master: string | null;
  xml_analyst: string | null;
  video_url: string | null;
  sport: PayloadSport;
  /** accuracy_sports.key, used for grading and the stat catalog. */
  sport_key: string | null;
  category: PayloadCategory;
  player_accuracy: null;
  deleted_at: string | null;
  deleted_by: string | null;
  /** Version the attempt was graded with. */
  master_version: number | null;
  current_master_version: number | null;
  /** Admin only. Always false for learners. */
  stale: boolean;
  legacy: boolean;
  stored_accuracy: number | null;
  anchored: boolean;
  siblings: { count: number; analysts: string[] };
  scope: { kind: "all" | "specific"; templateName: string | null; statCodes: string[] };
  round_name: string | null;
  sport_name: string | null;
  category_name: string | null;
};

export type CheckResponse = {
  check: CheckPayload;
  viewer: { isOwner: boolean; isAdmin: boolean };
};

/** The meta the disputes page reads for each check (no files). */
export type CheckMeta = Omit<
  CheckPayload,
  | "xml_master"
  | "xml_analyst"
  | "result_id"
  | "step_id"
  | "item_id"
  | "master_version"
  | "current_master_version"
  | "stale"
  | "legacy"
  | "stored_accuracy"
  | "anchored"
  | "siblings"
  | "scope"
  | "round_name"
  | "sport_name"
  | "category_name"
  | "sport_key"
>;

export type SaveBody = {
  item_id: string;
  expected_version?: number;
  edits?: { fixed: unknown[]; removed: string[]; added: unknown[] };
  scope_codes?: string[];
  result_id?: string;
  dispute_id?: number;
  reason?: string;
  file_name?: string;
  repair_version?: number;
};

export type SaveResponse = {
  version: number;
  unchanged?: true;
  regradedResult: { updated: number; failed: number } | null;
  staleRemaining: number;
  dispute: "confirmed" | "unchanged" | null;
};