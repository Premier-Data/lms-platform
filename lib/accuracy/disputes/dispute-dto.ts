// The dispute shape the copied pages read. check_id is the public check number, and the
// internal result id and user ids are never sent.
export type DisputeRow = {
  id: number;
  created_at: string;
  result_id: string;
  instance_id: string;
  side: "master" | "analyst";
  stat: string | null;
  player: string | null;
  team: string | null;
  code_time: number | null;
  raised_by: string | null;
  reason: string | null;
  category: "player_identification" | "stat_difference" | "timing_comparison" | null;
  status: "open" | "confirmed" | "denied";
  resolved_by: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
  resolved_master_version: number | null;
  deleted_at: string | null;
  deleted_by: string | null;
};

export type DisputeDto = Omit<
  DisputeRow,
  "result_id" | "raised_by_user_id" | "resolved_by_user_id"
> & { check_id: number };

export function toDisputeDto(row: DisputeRow, checkNo: number): DisputeDto {
  return {
    id: row.id,
    created_at: row.created_at,
    check_id: checkNo,
    instance_id: row.instance_id,
    side: row.side,
    stat: row.stat,
    player: row.player,
    team: row.team,
    code_time: row.code_time,
    raised_by: row.raised_by,
    reason: row.reason,
    category: row.category,
    status: row.status,
    resolved_by: row.resolved_by,
    resolved_at: row.resolved_at,
    resolution_note: row.resolution_note,
    resolved_master_version: row.resolved_master_version,
    deleted_at: row.deleted_at,
    deleted_by: row.deleted_by,
  };
}

export const DISPUTE_COLUMNS =
  "id, created_at, result_id, instance_id, side, stat, player, team, code_time, raised_by, reason, category, status, resolved_by, resolved_at, resolution_note, resolved_master_version, deleted_at, deleted_by";
