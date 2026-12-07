"use client";

// Accuracy history: every attempt, per learner and per check, with a trend chart. A learner sees
// their own attempts (RLS). A supervisor sees all attempts and can pick a learner.
// LMS-written. Reuses the dashboard's helpers, SportToggle and AccuracyTrendChart.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, Flag } from "lucide-react";
import SportToggle from "@/components/accuracy-compare/SportToggle";
import { accColor, fridayWeekLabel, formatDate, pct } from "@/lib/accuracy/history/dashboard-helpers";
import {
  NO_FILTERS,
  attemptsOf,
  chartPoints,
  filterHistory,
  sortHistory,
  weekOptions,
  type HistoryFilters,
  type KindFilter,
  type SortKey,
} from "@/lib/accuracy/history/filter-history";
import type { HistoryPage, HistoryRow } from "@/lib/accuracy/history/load-history";

const AccuracyTrendChart = dynamic(() => import("@/components/accuracy-history/AccuracyTrendChart"), { ssr: false });

const KINDS: KindFilter[] = ["all", "specific_stats", "golden_accuracy", "practice"];

function SortTh({
  k,
  sort,
  onSort,
  children,
}: {
  k: SortKey;
  sort: { key: SortKey; dir: "asc" | "desc" };
  onSort: (k: SortKey) => void;
  children: React.ReactNode;
}) {
  return (
    <th className="px-3 py-2 text-left">
      <button type="button" onClick={() => onSort(k)} className="inline-flex items-center gap-1 font-semibold">
        {children}
        {sort.key === k && (sort.dir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
      </button>
    </th>
  );
}

export default function HistoryClient({ isAdmin }: { isAdmin: boolean }) {
  const t = useTranslations("accuracyHistory");
  // The response is stored with the learner it was fetched for, so a change of learner shows the
  // loading state without setting state inside the effect.
  const [data, setData] = useState<{ key: string; rows: HistoryRow[]; total: number } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [filters, setFilters] = useState<HistoryFilters>(NO_FILTERS);
  const [checkSel, setCheckSel] = useState("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "date", dir: "desc" });

  // A supervisor's learner choice is also sent to the server so the 500 row bound applies to that learner.
  const learnerParam = isAdmin && filters.learner !== "all" ? filters.learner : null;
  const requestKey = learnerParam ?? "all";
  const rows = data && data.key === requestKey ? data.rows : null;
  const total = data && data.key === requestKey ? data.total : 0;
  const error = failedKey === requestKey ? t("loadFailed") : null;
  useEffect(() => {
    let live = true;
    const qs = new URLSearchParams({ limit: "500" });
    if (learnerParam) qs.set("learner", learnerParam);
    fetch(`/api/accuracy/history?${qs}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? String(res.status));
        return (await res.json()) as HistoryPage;
      })
      .then((page) => {
        if (!live) return;
        setData({ key: requestKey, rows: page.rows, total: page.total });
        setFailedKey(null);
      })
      .catch(() => live && setFailedKey(requestKey));
    return () => {
      live = false;
    };
  }, [learnerParam, requestKey]);

  const learners = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of rows ?? []) m.set(r.learner_id, r.learner_name);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [rows]);
  const checks = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of rows ?? []) m.set(r.item_id, r.item_title);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [rows]);

  const filtered = useMemo(() => {
    const base = filterHistory(rows ?? [], filters);
    return checkSel === "all" ? base : base.filter((r) => r.item_id === checkSel);
  }, [rows, filters, checkSel]);
  const sorted = useMemo(() => sortHistory(filtered, sort.key, sort.dir), [filtered, sort]);

  const points = useMemo(() => {
    const single = filters.learner !== "all" && checkSel !== "all";
    const list = single ? attemptsOf(filtered, filters.learner, checkSel) : filtered;
    return chartPoints(list, (r) => `${formatDate(r.created_at)} #${r.check_no}`);
  }, [filtered, filters.learner, checkSel]);

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "date" || key === "score" ? "desc" : "asc" }));
  const set = (patch: Partial<HistoryFilters>) => setFilters((f) => ({ ...f, ...patch }));

  const select = "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700";

  return (
    <div className="mx-auto max-w-7xl">
      <h1 className="text-3xl font-bold tracking-tight text-slate-900">{t("title")}</h1>
      <p className="mt-2 text-slate-500">{isAdmin ? t("subtitleAdmin") : t("subtitleLearner")}</p>

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <SportToggle value={filters.sport} onChange={(sport) => set({ sport })} />
        {isAdmin && (
          <select aria-label={t("learner")} className={select} value={filters.learner} onChange={(e) => set({ learner: e.target.value })}>
            <option value="all">{t("allLearners")}</option>
            {learners.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        )}
        <select aria-label={t("check")} className={select} value={checkSel} onChange={(e) => setCheckSel(e.target.value)}>
          <option value="all">{t("allChecks")}</option>
          {checks.map(([id, title]) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
        </select>
        <select aria-label={t("week")} className={select} value={filters.week} onChange={(e) => set({ week: e.target.value })}>
          <option value="all">{t("allWeeks")}</option>
          {weekOptions(rows ?? []).map((k) => (
            <option key={k} value={k}>
              {fridayWeekLabel(k)}
            </option>
          ))}
        </select>
        <select aria-label={t("checkType")} className={select} value={filters.kind} onChange={(e) => set({ kind: e.target.value as KindFilter })}>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`kind_${k}`)}
            </option>
          ))}
        </select>
        <input
          type="search"
          value={filters.search}
          onChange={(e) => set({ search: e.target.value })}
          placeholder={t("search")}
          aria-label={t("search")}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
        />
      </div>

      {error && (
        <p role="alert" className="mt-6 text-red-600">
          {error}
        </p>
      )}
      {rows === null && !error && <p className="mt-6 text-slate-500">{t("loading")}</p>}

      {rows !== null && (
        <>
          {total > rows.length && (
            <p className="mt-4 text-xs text-slate-500">{t("showingLatest", { shown: rows.length, total })}</p>
          )}
          <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="mb-2 text-sm font-semibold text-slate-700">{t("trend")}</h2>
            {points.length < 2 ? (
              <p className="py-6 text-center text-sm text-slate-500">{t("trendNeedsTwo")}</p>
            ) : (
              <div className="h-64">
                <AccuracyTrendChart data={points} />
              </div>
            )}
          </div>

          <div className="mt-6 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                <tr>
                  {isAdmin && <SortTh k="learner" sort={sort} onSort={toggleSort}>{t("learner")}</SortTh>}
                  <SortTh k="check" sort={sort} onSort={toggleSort}>{t("check")}</SortTh>
                  <th className="px-3 py-2 text-left">{t("round")}</th>
                  <th className="px-3 py-2 text-left">{t("sport")}</th>
                  <th className="px-3 py-2 text-left">{t("category")}</th>
                  <SortTh k="score" sort={sort} onSort={toggleSort}>{t("score")}</SortTh>
                  <SortTh k="date" sort={sort} onSort={toggleSort}>{t("date")}</SortTh>
                  <th className="px-3 py-2 text-left">{t("attempt")}</th>
                  <th className="px-3 py-2 text-left">{t("disputes")}</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {sorted.length === 0 && (
                  <tr>
                    <td colSpan={isAdmin ? 10 : 9} className="px-3 py-8 text-center text-slate-500">
                      {t("empty")}
                    </td>
                  </tr>
                )}
                {sorted.map((r) => (
                  <tr key={r.check_no} className="border-t border-slate-100">
                    {isAdmin && <td className="px-3 py-2 text-slate-800">{r.learner_name}</td>}
                    <td className="px-3 py-2 font-medium text-slate-900">{r.item_title}</td>
                    <td className="px-3 py-2 text-slate-600">{r.round_name ?? "-"}</td>
                    <td className="px-3 py-2 text-slate-600">{r.sport_name ?? "-"}</td>
                    <td className="px-3 py-2 text-slate-600">{r.template_name ?? "-"}</td>
                    <td className={`px-3 py-2 font-semibold ${accColor(r.accuracy)}`}>
                      {pct(r.accuracy)}
                      {r.stale && (
                        <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-800">{t("stale")}</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{formatDate(r.created_at)}</td>
                    <td className="px-3 py-2 text-slate-600">#{r.attempt_no}</td>
                    <td className="px-3 py-2">
                      {r.open_disputes > 0 && (
                        <Link
                          href={`/accuracy/compare?check=${r.check_no}`}
                          className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800"
                        >
                          <Flag size={11} /> {r.open_disputes}
                        </Link>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <Link href={`/accuracy/compare?check=${r.check_no}`} className="text-sm font-semibold text-indigo-600 hover:underline">
                        {t("open")}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
