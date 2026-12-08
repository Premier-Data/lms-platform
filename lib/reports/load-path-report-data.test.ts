import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchActiveAccuracyResults } from "./load-path-report-data";

// Minimal chainable stub: records whether the deleted_at filter was applied.
function stub(opts: { missingColumn: boolean }) {
  const calls: { filtered: boolean }[] = [];
  const rows = [{ id: "r1", step_id: "S1", user_id: "u1", created_at: "2026-05-01T00:00:00Z", accuracy: 0.5 }];
  const client = {
    from() {
      let filtered = false;
      const q: Record<string, unknown> = {};
      for (const m of ["select", "in", "order", "range"]) q[m] = () => q;
      q.is = (col: string) => {
        if (col === "deleted_at") filtered = true;
        return q;
      };
      q.then = (resolve: (v: unknown) => unknown) => {
        calls.push({ filtered });
        return resolve(
          filtered && opts.missingColumn
            ? { data: null, error: { code: "42703", message: "column accuracy_results.deleted_at does not exist" } }
            : { data: rows, error: null }
        );
      };
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

describe("fetchActiveAccuracyResults", () => {
  it("filters deleted checks", async () => {
    const { client, calls } = stub({ missingColumn: false });
    expect(await fetchActiveAccuracyResults(client, ["S1"])).toHaveLength(1);
    expect(calls).toEqual([{ filtered: true }]);
  });

  it("retries without the filter when deleted_at does not exist yet", async () => {
    const { client, calls } = stub({ missingColumn: true });
    expect(await fetchActiveAccuracyResults(client, ["S1"])).toHaveLength(1);
    expect(calls).toEqual([{ filtered: true }, { filtered: false }]);
  });

  it("returns nothing without steps", async () => {
    const { client, calls } = stub({ missingColumn: false });
    expect(await fetchActiveAccuracyResults(client, [])).toEqual([]);
    expect(calls).toEqual([]);
  });
});
