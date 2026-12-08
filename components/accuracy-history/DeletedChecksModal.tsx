"use client";
// Admin-only list of deleted checks, with Open (the compare page still shows a deleted check) and Restore.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { RotateCcw, Trash2, X } from "lucide-react";
import { formatDate } from "@/lib/accuracy/history/dashboard-helpers";
import type { HistoryPage, HistoryRow } from "@/lib/accuracy/history/load-history";
import { postHistoryAction } from "./SavedChecksCard";

export default function DeletedChecksModal({ onClose, onRestored }: { onClose: () => void; onRestored: () => void }) {
  const t = useTranslations("accuracyHistory");
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    fetch("/api/accuracy/history?deleted=1&limit=500", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        return (await res.json()) as HistoryPage;
      })
      .then((page) => {
        if (!live) return;
        setRows(page.rows);
        setError(null);
      })
      .catch(() => {
        if (!live) return;
        setError(t("loadFailed"));
        setRows([]);
      });
    return () => {
      live = false;
    };
  }, [tick, t]);

  async function restore(checkNo: number) {
    setBusy(checkNo);
    try {
      await postHistoryAction({ action: "restore", check_no: checkNo });
      setTick((n) => n + 1);
      onRestored();
    } catch (e) {
      window.alert(e instanceof Error && e.message !== "" ? `${t("restoreFailed")} ${e.message}` : t("restoreFailed"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4" role="dialog" aria-modal="true" aria-label={t("deletedChecks")}>
      <div className="max-h-[85vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-800">
            <Trash2 size={18} /> {t("deletedChecks")}
          </h2>
          <button type="button" onClick={onClose} aria-label={t("close")} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
            <X size={18} />
          </button>
        </div>
        {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        {rows === null ? (
          <p className="py-8 text-center text-sm text-slate-400">{t("loading")}</p>
        ) : rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-400">{t("deletedEmpty")}</p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2">{t("colCheckNo")}</th>
                  <th className="px-3 py-2">{t("colMatch")}</th>
                  <th className="px-3 py-2">{t("colAnalyst")}</th>
                  <th className="px-3 py-2">{t("colDeleted")}</th>
                  <th className="px-3 py-2">{t("colBy")}</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.check_no} className="border-t border-slate-100">
                    <td className="whitespace-nowrap px-3 py-2 font-medium tabular-nums text-slate-600">#{r.check_no}</td>
                    <td className="px-3 py-2 font-medium text-slate-700">{r.item_title}</td>
                    <td className="px-3 py-2 text-slate-600">{r.learner_name || "-"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-500">{r.deleted_at ? formatDate(r.deleted_at) : "-"}</td>
                    <td className="px-3 py-2 text-slate-500">{r.deleted_by || "-"}</td>
                    <td className="px-3 py-2">
                      <div className="flex items-center justify-end gap-3">
                        <Link href={`/accuracy/compare?check=${r.check_no}`} className="text-xs font-medium text-sky-600 hover:text-sky-800">
                          {t("open")}
                        </Link>
                        <button
                          type="button"
                          onClick={() => void restore(r.check_no)}
                          disabled={busy === r.check_no}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                        >
                          <RotateCcw size={12} />
                          {busy === r.check_no ? t("restoring") : t("restore")}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
