"use client";
// "All analysts" and "By location" tabs (admin only). One row per learner or per profile location,
// with the average overall accuracy. Picking an analyst shows their trend.
import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { accColor, fridayWeekLabel, formatDate, pct } from "@/lib/accuracy/history/dashboard-helpers";
import { analystSummaries, locationSummaries } from "@/lib/accuracy/history/aggregate";
import { NO_FILTERS, chartPoints, filterHistory, weekOptions, type CategoryFilter } from "@/lib/accuracy/history/filter-history";
import { HISTORY_CATEGORIES, type HistoryRow } from "@/lib/accuracy/history/load-history";

const AccuracyTrendChart = dynamic(() => import("@/components/accuracy-history/AccuracyTrendChart"), { ssr: false });

export default function AnalystsTable({ rows, mode }: { rows: HistoryRow[]; mode: "analysts" | "locations" }) {
  const t = useTranslations("accuracyHistory");
  const [week, setWeek] = useState("all");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const scoped = useMemo(() => filterHistory(rows, { ...NO_FILTERS, week, category }), [rows, week, category]);
  const summaries = useMemo(() => (mode === "analysts" ? analystSummaries(scoped) : locationSummaries(scoped)), [scoped, mode]);
  const points = useMemo(() => {
    if (mode !== "analysts" || !selected) return [];
    return chartPoints(
      rows.filter((r) => r.learner_id === selected),
      (r) => `${formatDate(r.created_at)} #${r.check_no}`
    );
  }, [rows, mode, selected]);
  const selectedName = summaries.find((s) => s.key === selected)?.name ?? rows.find((r) => r.learner_id === selected)?.learner_name ?? "";
  const control = "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-slate-500 focus:outline-none";
  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
          <h2 className="text-sm font-semibold text-slate-700">{mode === "analysts" ? t("tabAnalysts") : t("tabLocations")}</h2>
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-500">{t("week")}</label>
            <select value={week} onChange={(e) => setWeek(e.target.value)} className={control} aria-label={t("weekFilterLabel")}>
              <option value="all">{t("allWeeks")}</option>
              {weekOptions(rows).map((w) => (
                <option key={w} value={w}>
                  {fridayWeekLabel(w)}
                </option>
              ))}
            </select>
            <label className="text-xs font-medium text-slate-500">{t("category")}</label>
            <select value={category} onChange={(e) => setCategory(e.target.value as CategoryFilter)} className={control} aria-label={t("categoryFilterLabel")}>
              <option value="all">{t("allCategories")}</option>
              {HISTORY_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`cat_${c}`)}
                </option>
              ))}
              <option value="none">{t("uncategorised")}</option>
            </select>
          </div>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">{mode === "analysts" ? t("analystName") : t("locationName")}</th>
              <th className="px-4 py-2 text-right">{t("checksCount")}</th>
              <th className="px-4 py-2 text-right">{t("average")}</th>
              <th className="px-4 py-2 text-right">{t("latest")}</th>
            </tr>
          </thead>
          <tbody>
            {summaries.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                  {t("empty")}
                </td>
              </tr>
            )}
            {summaries.map((s) => (
              <tr
                key={s.key}
                onClick={mode === "analysts" ? () => setSelected(s.key === selected ? null : s.key) : undefined}
                className={`border-t border-slate-100 ${mode === "analysts" ? "cursor-pointer hover:bg-slate-50" : ""} ${s.key === selected ? "bg-slate-50" : ""}`}
              >
                <td className="px-4 py-2 font-medium text-slate-800">{s.name}</td>
                <td className="px-4 py-2 text-right tabular-nums text-slate-600">{s.checks}</td>
                <td className={`px-4 py-2 text-right font-semibold tabular-nums ${accColor(s.average)}`}>{pct(s.average)}</td>
                <td className="px-4 py-2 text-right text-slate-600">{formatDate(s.latest)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {mode === "analysts" && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          {!selected ? (
            <p className="py-6 text-center text-sm text-slate-500">{t("pickAnalyst")}</p>
          ) : (
            <>
              <h2 className="mb-2 text-sm font-semibold text-slate-700">{t("trendFor", { name: selectedName })}</h2>
              {points.length < 2 ? (
                <p className="py-6 text-center text-sm text-slate-500">{t("trendNeedsTwo")}</p>
              ) : (
                <div className="h-64">
                  <AccuracyTrendChart data={points} />
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
