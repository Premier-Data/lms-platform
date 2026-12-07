// Replacement for the dashboard's disputeDailyExcel: a CSV of the Daily table.
import type { DailyTable } from "@/lib/accuracy/disputes/dailyBreakdown";
import { btOr } from "../i18n-bridge";
import { downloadCsv } from "./csv";

/** "yyyy-mm-dd" to "dd/mm/yyyy" */
function dmy(ymd: string): string {
  const [y, m, d] = ymd.split("-");
  return `${d}/${m}/${y}`;
}

export function dailySheetRows(table: DailyTable, roleLabel: (r: string | null) => string): (string | number)[][] {
  return [
    [btOr("shim.export_person", "Person"), btOr("shim.export_role", "Role"), ...table.days.map(dmy), btOr("shim.export_total", "Total")],
    ...table.rows.map((r) => [r.person, roleLabel(r.role), ...table.days.map((d) => r.byDay[d] ?? 0), r.total]),
    [btOr("shim.export_total", "Total"), "", ...table.days.map((d) => table.totals.byDay[d] ?? 0), table.totals.total],
  ];
}

export async function downloadDisputeDailyExcel(
  table: DailyTable,
  measureLabel: string,
  fileLabel: string,
  roleLabel: (r: string | null) => string
): Promise<void> {
  const safe = `${measureLabel}_${fileLabel}`.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 60);
  downloadCsv(`disputes_daily_${safe}.csv`, dailySheetRows(table, roleLabel));
}
