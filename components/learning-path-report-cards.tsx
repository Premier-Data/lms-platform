"use client";
import { useState } from "react";
import Link from "next/link";
import { CollapsibleGroup, CollapsibleSection } from "@/components/collapsible-section";
import type { LearnerReport, PathReport, ReportCell } from "@/lib/reports/learning-path-report";

function fmtDate(iso: string) {
  const d = new Date(iso);
  const base = d.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short" }).replace(",", "");
  return d.getFullYear() === new Date().getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

const pctText = (n: number | null) => (n === null ? "-" : `${n.toFixed(1)}%`);

function cellView(cell: ReportCell | undefined): { cls: string; text: string } {
  const none = { cls: "text-slate-400", text: "-" };
  if (!cell) return none;
  if (cell.kind === "course") {
    if (cell.status === "completed")
      return { cls: "bg-green-100 text-green-800", text: cell.completedAt ? fmtDate(cell.completedAt) : "Completed" };
    if (cell.status === "in_progress")
      return { cls: "bg-amber-50 text-amber-700", text: `${cell.lessonsDone}/${cell.lessonsTotal} lessons` };
    return none;
  }
  if (cell.kind === "quiz") {
    if (cell.status === "passed") return { cls: "bg-green-100 text-green-800", text: pctText(cell.bestPct) };
    if (cell.status === "failed") return { cls: "bg-red-50 text-red-700", text: pctText(cell.bestPct) };
    return none;
  }
  if (cell.status === "scored") return { cls: "bg-green-100 text-green-800", text: pctText(cell.bestPct) };
  if (cell.status === "signed_off") return { cls: "bg-green-100 text-green-800", text: "Signed off" };
  return none;
}

type SortKey = "name" | "completion" | "quiz" | "accuracy";

function sortValue(l: LearnerReport, k: SortKey): string | number {
  if (k === "name") return l.name.toLowerCase();
  if (k === "completion") return l.completionPct;
  if (k === "quiz") return l.quizAvg ?? -1;
  return l.accuracyAvg ?? -1;
}

function PathCard({ report }: { report: PathReport }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "name", dir: "asc" });
  const [query, setQuery] = useState("");
  const s = report.summary;
  const q = query.trim().toLowerCase();
  const rows = report.learners
    .filter((l) => !q || l.name.toLowerCase().includes(q) || l.email.toLowerCase().includes(q))
    .sort((a, b) => {
      const x = sortValue(a, sort.key);
      const y = sortValue(b, sort.key);
      const c = x < y ? -1 : x > y ? 1 : 0;
      return sort.dir === "asc" ? c : -c;
    });
  const toggleSort = (key: SortKey) =>
    setSort((p) => (p.key === key ? { key, dir: p.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "name" ? "asc" : "desc" }));
  const th = (k: SortKey, label: string, sticky?: string) => (
    <th key={k} className={`${sticky ?? ""} bg-slate-50 px-4 py-3 font-semibold`}>
      <button type="button" onClick={() => toggleSort(k)} className="inline-flex items-center gap-1 hover:text-slate-900">
        {label}
        {sort.key === k && <span className="text-xs">{sort.dir === "asc" ? "\u25B2" : "\u25BC"}</span>}
      </button>
    </th>
  );

  return (
    <CollapsibleSection
      id={report.id}
      defaultOpen={false}
      title={report.title}
      subtitle={`${s.learnerCount} learner${s.learnerCount === 1 ? "" : "s"}`}
      summary={`Avg completion ${pctText(s.avgCompletionPct)} \u00B7 Avg quiz ${pctText(s.avgQuizPct)} \u00B7 Avg accuracy ${pctText(s.avgAccuracyPct)}`}
    >
      {report.columns.length === 0 ? (
        <p className="py-2 text-sm text-slate-400">No courses or steps in this path.</p>
      ) : report.learners.length === 0 ? (
        <p className="py-2 text-sm text-slate-400">No learners assigned.</p>
      ) : (
        <>
          <div className="mb-3">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search learners"
              aria-label="Search learners"
              className="w-full max-w-xs rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div className="max-h-[65vh] overflow-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full whitespace-nowrap text-left text-sm">
              <thead className="sticky top-0 z-20 border-b border-slate-200 bg-slate-50 text-slate-700">
                <tr>
                  {th("name", "Learner", "sticky left-0 z-30 min-w-[200px]")}
                  {th("completion", "Overall", "sticky left-[200px] z-30")}
                  {th("quiz", "Quiz avg")}
                  {th("accuracy", "Accuracy avg")}
                  {report.columns.map((c) => (
                    <th key={c.key} className="px-4 py-3 font-semibold" title={c.kind === "course" ? "Course" : c.kind === "quiz" ? "Quiz / assessment" : "Accuracy step"}>
                      {c.title}
                      <span className="ml-1 text-xs font-normal text-slate-400">
                        {c.kind === "course" ? "" : c.kind === "quiz" ? "quiz" : "accuracy"}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((l) => (
                  <tr key={l.id}>
                    <td className="sticky left-0 z-10 bg-white px-4 py-2 font-medium text-slate-900" title={l.email}>
                      <Link href={`/admin/learners/${l.id}`} className="hover:text-pd-red hover:underline">
                        {l.name}
                      </Link>
                    </td>
                    <td className="sticky left-[200px] z-10 bg-white px-4 py-2 text-slate-700">
                      {l.completionPct.toFixed(0)}%{" "}
                      <span className="text-xs text-slate-400">
                        ({l.itemsDone}/{l.itemsTotal})
                      </span>
                    </td>
                    <td className="px-4 py-2 text-slate-700">
                      {pctText(l.quizAvg)}
                      {l.quizzesTotal > 0 && (
                        <span className="ml-1 text-xs text-slate-400">
                          ({l.quizzesPassed}/{l.quizzesTotal} passed)
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2 text-slate-700">{pctText(l.accuracyAvg)}</td>
                    {report.columns.map((c) => {
                      const v = cellView(l.cells[c.key]);
                      return (
                        <td key={c.key} className={`px-4 py-2 ${v.cls}`}>
                          {v.text}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={report.columns.length + 4} className="px-4 py-6 text-center text-slate-400">
                      No learners match.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </CollapsibleSection>
  );
}

export default function LearningPathReportCards({ reports }: { reports: PathReport[] }) {
  return (
    <section className="space-y-4">
      <CollapsibleGroup storageKey="admin-path-reports-open" ids={reports.map((p) => p.id)}>
        {reports.map((r) => (
          <PathCard key={r.id} report={r} />
        ))}
      </CollapsibleGroup>
    </section>
  );
}
