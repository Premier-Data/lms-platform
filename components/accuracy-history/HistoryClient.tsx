"use client";
// Accuracy History, laid out like the reporting dashboard's page: title, view tabs, sport chips,
// Deleted checks button, overall averages and the Saved checks table. A learner sees only their own
// checks (RLS) and no delete controls. An admin also gets the All analysts and By location tabs.
// LMS-written. Reuses SportToggle and AccuracyTrendChart.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { History, Trash2 } from "lucide-react";
import SportToggle from "@/components/accuracy-compare/SportToggle";
import { overallAverage } from "@/lib/accuracy/history/aggregate";
import { accColor, pct } from "@/lib/accuracy/history/dashboard-helpers";
import { NO_FILTERS, filterHistory, type SportFilter } from "@/lib/accuracy/history/filter-history";
import type { HistoryCategory, HistoryPage, HistoryRow } from "@/lib/accuracy/history/load-history";
import AnalystsTable from "./AnalystsTable";
import DeletedChecksModal from "./DeletedChecksModal";
import SavedChecksCard from "./SavedChecksCard";

type View = "history" | "analysts" | "locations";

export default function HistoryClient({ isAdmin }: { isAdmin: boolean }) {
  const t = useTranslations("accuracyHistory");
  const [data, setData] = useState<{ rows: HistoryRow[]; total: number; deleteReady: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const [view, setView] = useState<View>("history");
  const [sport, setSport] = useState<SportFilter>("all");
  const [showDeleted, setShowDeleted] = useState(false);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    let live = true;
    fetch("/api/accuracy/history?limit=500", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        return (await res.json()) as HistoryPage;
      })
      .then((page) => {
        if (!live) return;
        setData({ rows: page.rows, total: page.total, deleteReady: page.deleteReady });
        setFailed(false);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [tick]);

  const all = data?.rows ?? null;
  const checks = useMemo(() => filterHistory(all ?? [], { ...NO_FILTERS, sport }), [all, sport]);
  const average = useMemo(() => overallAverage(checks), [checks]);
  const patchCategory = (checkNo: number, category: HistoryCategory | null) =>
    setData((d) => (d ? { ...d, rows: d.rows.map((r) => (r.check_no === checkNo ? { ...r, category } : r)) } : d));
  const deleteReady = data?.deleteReady ?? false;
  const tab = (v: View) =>
    `rounded-md px-3 py-1.5 text-xs font-semibold transition ${view === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`;

  return (
    <div className="mx-auto max-w-[1600px]">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-3xl font-bold tracking-tight text-slate-900">
            <History size={26} /> {t("title")}
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">{isAdmin ? t("subtitleAdmin") : t("subtitleLearner")}</p>
        </div>
        <div className="flex items-center gap-2">
          {isAdmin && (
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button type="button" onClick={() => setView("history")} className={tab("history")}>
                {t("tabHistory")}
              </button>
              <button type="button" onClick={() => setView("analysts")} className={tab("analysts")}>
                {t("tabAnalysts")}
              </button>
              <button type="button" onClick={() => setView("locations")} className={tab("locations")}>
                {t("tabLocations")}
              </button>
            </div>
          )}
          <SportToggle value={sport} onChange={setSport} />
          {isAdmin && deleteReady && (
            <button
              type="button"
              onClick={() => setShowDeleted(true)}
              title={t("deletedChecksTitle")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 shadow-sm hover:bg-slate-50"
            >
              <Trash2 size={14} /> {t("deletedChecks")}
            </button>
          )}
        </div>
      </div>
      {isAdmin && data && !deleteReady && (
        <p role="status" className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          {t("migrationNote")}
        </p>
      )}
      {failed && (
        <p role="alert" className="mb-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {t("loadFailed")}
        </p>
      )}
      {all === null && !failed && <p className="text-slate-600">{t("loading")}</p>}
      {all !== null && data && (
        <>
          {all.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-slate-500">{t("noChecks")}</div>
          ) : checks.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-slate-500">{t("noSportChecks")}</div>
          ) : view !== "history" && isAdmin ? (
            <AnalystsTable rows={checks} mode={view} />
          ) : (
            <div className="space-y-6">
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t("overallAverages")}{" "}
                  <span className="font-normal normal-case text-slate-400">{t("acrossChecks", { count: checks.length })}</span>
                </p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                    <div className="text-[10px] uppercase tracking-wide text-slate-400">{t("overall")}</div>
                    <div className={`mt-0.5 text-lg font-bold ${average != null ? accColor(average) : "text-slate-800"}`}>
                      {average != null ? pct(average) : "-"}
                    </div>
                  </div>
                </div>
              </div>
              {data.total > all.length && <p className="text-xs text-slate-500">{t("showingLatest", { shown: all.length, total: data.total })}</p>}
              <SavedChecksCard rows={checks} isAdmin={isAdmin} deleteReady={deleteReady} onReload={reload} onCategoryChanged={patchCategory} />
            </div>
          )}
        </>
      )}
      {showDeleted && <DeletedChecksModal onClose={() => setShowDeleted(false)} onRestored={reload} />}
    </div>
  );
}
