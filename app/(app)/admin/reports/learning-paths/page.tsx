import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildPathReport, type PathReport } from "@/lib/reports/learning-path-report";
import { loadPathReportInputs } from "@/lib/reports/load-path-report-data";
import LearningPathReportCards from "@/components/learning-path-report-cards";

// Admin only: app/(app)/admin/layout.tsx redirects everyone else.
export const dynamic = "force-dynamic";

export default async function LearningPathReportsPage() {
  const admin = createAdminClient();
  let reports: PathReport[] = [];
  let error = "";
  try {
    reports = (await loadPathReportInputs(admin)).map(buildPathReport);
  } catch (e) {
    error = e instanceof Error ? e.message : "Couldn't load learning path reports.";
  }

  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <div>
        <Link href="/admin/reports" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft size={14} />
          Back to Reports
        </Link>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">Learning path reports</h1>
        <div className="mt-3 h-1 w-12 rounded-full bg-pd-red" />
        <p className="mt-4 text-slate-500">
          Completion, quiz and assessment scores, and accuracy for every learner assigned to each learning path. Scores
          are each learner&apos;s best attempt. Deleted accuracy checks are not counted.
        </p>
      </div>
      {error && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">{error}</div>}
      {!error && reports.length === 0 ? (
        <p className="text-sm text-slate-400">No learning paths yet.</p>
      ) : (
        <LearningPathReportCards reports={reports} />
      )}
    </div>
  );
}
