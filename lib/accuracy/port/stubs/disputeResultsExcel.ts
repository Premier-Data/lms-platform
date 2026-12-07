// Replacement for the dashboard's disputeResultsExcel: a CSV of the disputes of one check.
import { btOr } from "../i18n-bridge";
import { downloadCsv } from "./csv";

export interface ExportDispute {
  id: number;
  stat: string | null;
  code_time: number | null;
  reason: string | null;
  category: string | null;
  status: "open" | "confirmed" | "denied";
  resolution_note: string | null;
}

export interface DisputeResultsInput {
  match: string;
  master: string;
  analyst: string;
  date: string;
  disputes: ExportDispute[];
  categoryLabel: (category: string | null) => string;
}

function stamp(seconds: number | null): string {
  if (seconds == null || !Number.isFinite(seconds)) return "";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export async function downloadDisputeResultsExcel(input: DisputeResultsInput): Promise<void> {
  const result = {
    confirmed: btOr("shim.result_accepted", "Accepted"),
    denied: btOr("shim.result_rejected", "Rejected"),
    open: btOr("shim.result_open", "Open"),
  };
  const rows: (string | number | null)[][] = [
    [input.match],
    [btOr("shim.export_master", "Master"), input.master],
    [btOr("shim.export_learner", "Learner"), input.analyst],
    [btOr("shim.export_date", "Date"), input.date],
    [],
    [
      btOr("shim.export_timestamp", "Timestamp"),
      btOr("shim.export_statistic", "Statistic"),
      btOr("shim.export_category", "Dispute category"),
      btOr("shim.export_reason", "Reason"),
      btOr("shim.export_result", "Result"),
      btOr("shim.export_notes", "Resolution notes"),
    ],
    ...input.disputes.map((d) => [
      stamp(d.code_time),
      d.stat ?? "",
      input.categoryLabel(d.category),
      d.reason ?? "",
      result[d.status],
      d.resolution_note ?? "",
    ]),
  ];
  const safe = input.match.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 60) || "disputes";
  downloadCsv(`disputes_${safe}.csv`, rows);
}
