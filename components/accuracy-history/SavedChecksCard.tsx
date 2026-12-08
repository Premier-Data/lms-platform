"use client";
// "Saved checks" card of the Accuracy History page: Week and Category filters, CSV export and the
// table (CHECK #, DATE, MATCH, ANALYST, CATEGORY, OVR, EX/MAS, DISP, bin). Same layout as the dashboard.
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, Download, Flag, Trash2 } from "lucide-react";
import { accColor, fridayWeekLabel, formatDate, pct } from "@/lib/accuracy/history/dashboard-helpers";
import { savedChecksCsv } from "@/lib/accuracy/history/export-csv";
import { NO_FILTERS, filterHistory, sortHistory, weekOptions, type CategoryFilter, type SortKey } from "@/lib/accuracy/history/filter-history";
import { HISTORY_CATEGORIES, type HistoryCategory, type HistoryRow } from "@/lib/accuracy/history/load-history";

export async function postHistoryAction(body: Record<string, unknown>): Promise<void> {
  const res = await fetch("/api/admin/accuracy/history", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? String(res.status));
}

function SortHead({
  label,
  col,
  sort,
  onSort,
  align = "right",
}: {
  label: string;
  col: SortKey;
  sort: { key: SortKey; dir: "asc" | "desc" };
  onSort: (k: SortKey) => void;
  align?: "left" | "right" | "center";
}) {
  const justify = align === "left" ? "justify-start" : align === "center" ? "justify-center" : "justify-end";
  return (
    <button type="button" onClick={() => onSort(col)} className={`flex w-full items-center gap-1 font-semibold uppercase tracking-wide ${justify}`}>
      {label}
      {sort.key === col && (sort.dir === "asc" ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
    </button>
  );
}

export default function SavedChecksCard({
  rows,
  isAdmin,
  deleteReady,
  onReload,
  onCategoryChanged,
}: {
  /** Checks of the selected sport. */
  rows: HistoryRow[];
  isAdmin: boolean;
  deleteReady: boolean;
  onReload: () => void;
  onCategoryChanged: (checkNo: number, category: HistoryCategory | null) => void;
}) {
  const t = useTranslations("accuracyHistory");
  const router = useRouter();
  const [week, setWeek] = useState("all");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "checkNo", dir: "desc" });
  const catLabel = (c: HistoryCategory | null) => (c ? t(`cat_${c}`) : t("uncategorised"));
  const shown = useMemo(
    () => sortHistory(filterHistory(rows, { ...NO_FILTERS, week, category }), sort.key, sort.dir),
    [rows, week, category, sort]
  );
  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "match" || key === "analyst" || key === "category" ? "asc" : "desc" }));
  const canEdit = isAdmin && deleteReady;

  function exportCsv() {
    const csv = savedChecksCsv(shown, catLabel);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `accuracy-checks-${week === "all" ? "all-weeks" : `week-${week}`}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
  async function remove(checkNo: number) {
    if (!window.confirm(t("deleteConfirm"))) return;
    try {
      await postHistoryAction({ action: "delete", check_no: checkNo });
      onReload();
    } catch (e) {
      window.alert(e instanceof Error && e.message !== "" ? `${t("deleteFailed")} ${e.message}` : t("deleteFailed"));
    }
  }
  async function changeCategory(checkNo: number, value: string) {
    const next = value === "" ? null : (value as HistoryCategory);
    try {
      await postHistoryAction({ action: "set_category", check_no: checkNo, category: next });
      onCategoryChanged(checkNo, next);
    } catch (e) {
      window.alert(e instanceof Error && e.message !== "" ? `${t("categoryFailed")} ${e.message}` : t("categoryFailed"));
    }
  }

  const control = "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-slate-500 focus:outline-none";
  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
        <h2 className="text-sm font-semibold text-slate-700">{t("savedChecks")}</h2>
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
          <button
            type="button"
            onClick={exportCsv}
            disabled={shown.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            title={t("exportTitle")}
          >
            <Download size={13} /> {t("exportCsv")}
            {shown.length > 0 ? ` (${shown.length})` : ""}
          </button>
        </div>
      </div>
      <div className="max-h-[460px] overflow-y-auto">
        <table className="w-full table-fixed text-xs">
          <thead className="sticky top-0 z-10 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="w-20 px-2.5 py-2">
                <SortHead label={t("colCheckNo")} col="checkNo" sort={sort} onSort={toggleSort} align="left" />
              </th>
              <th className="w-24 px-2.5 py-2">
                <SortHead label={t("colDate")} col="date" sort={sort} onSort={toggleSort} align="left" />
              </th>
              <th className="w-40 px-2.5 py-2">
                <SortHead label={t("colMatch")} col="match" sort={sort} onSort={toggleSort} align="left" />
              </th>
              {isAdmin && (
                <th className="w-28 px-2.5 py-2">
                  <SortHead label={t("colAnalyst")} col="analyst" sort={sort} onSort={toggleSort} align="left" />
                </th>
              )}
              <th className="w-32 px-2.5 py-2">
                <SortHead label={t("colCategory")} col="category" sort={sort} onSort={toggleSort} align="left" />
              </th>
              <th className="w-14 px-2 py-2 text-right">
                <SortHead label={t("colOvr")} col="ovr" sort={sort} onSort={toggleSort} />
              </th>
              <th className="w-20 px-2 py-2 text-right">
                <SortHead label={t("colExMas")} col="exactMaster" sort={sort} onSort={toggleSort} />
              </th>
              <th className="w-16 px-2 py-2 text-center">
                <SortHead label={t("colDisp")} col="disputes" sort={sort} onSort={toggleSort} align="center" />
              </th>
              {canEdit && <th className="w-8 px-1 py-2" />}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr>
                <td colSpan={canEdit ? (isAdmin ? 9 : 8) : isAdmin ? 8 : 7} className="px-3 py-8 text-center text-slate-500">
                  {t("empty")}
                </td>
              </tr>
            )}
            {shown.map((r) => (
              <tr
                key={r.check_no}
                onClick={() => router.push(`/accuracy/compare?check=${r.check_no}`)}
                className="cursor-pointer border-t border-slate-100 hover:bg-slate-50"
                title={t("openCheck")}
              >
                <td className="whitespace-nowrap px-2.5 py-2 font-medium tabular-nums text-slate-600">#{r.check_no}</td>
                <td className="whitespace-nowrap px-2.5 py-2 text-slate-600">{formatDate(r.created_at)}</td>
                <td className="px-2.5 py-2 text-slate-700">
                  <span className="block truncate" title={r.item_title}>
                    {r.item_title}
                  </span>
                </td>
                {isAdmin && <td className="truncate px-2.5 py-2 font-medium text-slate-700">{r.learner_name || "-"}</td>}
                <td className="px-2.5 py-2" onClick={(e) => e.stopPropagation()}>
                  {canEdit ? (
                    <select
                      value={r.category ?? ""}
                      onChange={(e) => void changeCategory(r.check_no, e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 focus:border-slate-500 focus:outline-none"
                      title={t("changeCategory")}
                      aria-label={t("colCategory")}
                    >
                      <option value="">- {t("uncategorised")}</option>
                      {HISTORY_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {t(`cat_${c}`)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="block truncate text-slate-600">{catLabel(r.category)}</span>
                  )}
                </td>
                <td className={`px-2 py-2 text-right font-medium tabular-nums ${accColor(r.accuracy)}`}>
                  {pct(r.accuracy)}
                  {r.stale && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-800">{t("stale")}</span>}
                </td>
                <td className="whitespace-nowrap px-2 py-2 text-right text-slate-600">
                  {r.exact}/{r.master_total}
                </td>
                <td className="px-2 py-2 text-center">
                  {r.open_disputes > 0 ? (
                    <Link
                      href={`/accuracy/compare?check=${r.check_no}`}
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700 hover:bg-amber-200"
                      title={t("viewDisputes")}
                    >
                      <Flag size={11} /> {r.open_disputes}
                    </Link>
                  ) : (
                    <span className="text-xs text-slate-400">-</span>
                  )}
                </td>
                {canEdit && (
                  <td className="px-1 py-2 text-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void remove(r.check_no);
                      }}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      title={t("deleteCheck")}
                      aria-label={t("deleteCheck")}
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
