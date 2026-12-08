// CSV of the saved checks shown on the history page. Pure. Same shape as the dashboard export.
import { formatDate } from "./dashboard-helpers";
import type { HistoryRow } from "./load-history";

const cell = (s: string) => `"${s.replace(/"/g, '""')}"`;

export const CSV_HEADER = ["Check #", "Date", "Match", "Analyst", "Category", "Overall %", "Exact", "Master total", "Open disputes"];

export function savedChecksCsv(rows: HistoryRow[], categoryLabel: (c: HistoryRow["category"]) => string = (c) => c ?? ""): string {
  const lines = rows.map((r) =>
    [
      String(r.check_no),
      formatDate(r.created_at),
      r.item_title,
      r.learner_name,
      categoryLabel(r.category),
      (r.accuracy * 100).toFixed(1),
      String(r.exact),
      String(r.master_total),
      String(r.open_disputes),
    ]
      .map(cell)
      .join(",")
  );
  return [CSV_HEADER.map(cell).join(","), ...lines].join("\r\n");
}
