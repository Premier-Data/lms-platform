import { describe, expect, it } from "vitest";
import { toDisputeDto, type DisputeRow } from "./dispute-dto";

describe("toDisputeDto", () => {
  it("uses check_no as check_id and never sends internal ids", () => {
    const row = {
      id: 3, created_at: "t", result_id: "uuid-1", instance_id: "i", side: "master", stat: "Goal", player: "P",
      team: "T", code_time: 1, raised_by: "Ann", reason: null, category: null, status: "open", resolved_by: null,
      resolved_at: null, resolution_note: null, resolved_master_version: null, deleted_at: null, deleted_by: null,
      raised_by_user_id: "u1", resolved_by_user_id: "u2",
    } as DisputeRow & { raised_by_user_id: string; resolved_by_user_id: string };
    const dto = toDisputeDto(row, 1035) as Record<string, unknown>;
    expect(dto.check_id).toBe(1035);
    expect("result_id" in dto).toBe(false);
    expect("raised_by_user_id" in dto).toBe(false);
    expect("resolved_by_user_id" in dto).toBe(false);
    expect(dto.raised_by).toBe("Ann");
  });
});