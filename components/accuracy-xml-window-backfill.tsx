"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileCheck2, Loader2, X } from "lucide-react";
import type { BackfillApplyResult, BackfillPlan } from "@/lib/accuracy/master-window-backfill";

const API = "/api/admin/accuracy/masters/xml-window/backfill";

type Row = { itemId: string; title: string; state: "pending" | "running" | "done" | "failed" | "skipped"; text: string };

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

/** One-off button + dialog: mark every existing master "from SportsCode XML" and regrade. Does nothing until clicked. */
export function AccuracyXmlWindowBackfill() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<BackfillPlan | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [wrote, setWrote] = useState(false);
  const [finished, setFinished] = useState(false);

  function close() {
    const refresh = wrote;
    setOpen(false);
    setPlan(null);
    setError("");
    setRows([]);
    setWrote(false);
    setFinished(false);
    if (refresh) router.refresh();
  }

  async function dryRun() {
    setLoading(true);
    setError("");
    setRows([]);
    setFinished(false);
    try {
      const res = await fetch(API, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error || `Request failed (${res.status})`);
      else setPlan(data as BackfillPlan);
    } catch {
      setError("Network error");
    }
    setLoading(false);
  }

  async function apply() {
    if (!plan) return;
    const todo = plan.items.filter((i) => i.state === "unmarked");
    if (!window.confirm(`Mark ${todo.length} master${todo.length === 1 ? "" : "s"} as "from SportsCode XML" and regrade ${plan.totals.attemptsToRegrade} attempt${plan.totals.attemptsToRegrade === 1 ? "" : "s"}? This writes the live database.`)) return;
    setRunning(true);
    setFinished(false);
    const list: Row[] = todo.map((i) => ({ itemId: i.itemId, title: i.title, state: "pending", text: "" }));
    setRows(list);
    const set = (idx: number, p: Partial<Row>) => {
      list[idx] = { ...list[idx], ...p };
      setRows([...list]);
    };
    for (let idx = 0; idx < list.length; idx++) {
      set(idx, { state: "running" });
      try {
        const { ok, data } = await postJson(API, { item_id: list[idx].itemId });
        if (!ok) {
          set(idx, { state: "failed", text: data.error || "Request failed" });
          continue;
        }
        const r = data as BackfillApplyResult;
        if (r.status === "failed") {
          set(idx, { state: "failed", text: r.error });
        } else if (r.status === "skipped") {
          set(idx, { state: "skipped", text: "Already marked" });
        } else {
          setWrote(true);
          let regraded = r.regraded;
          let failed = r.failed;
          let remaining = r.remaining;
          let after = r.nextAfterId;
          while (remaining > 0) {
            const g = await postJson("/api/admin/accuracy/masters/regrade", { item_id: list[idx].itemId, after_id: after });
            if (!g.ok) break;
            regraded += g.data.updated ?? 0;
            failed += g.data.failed ?? 0;
            remaining = g.data.remaining ?? 0;
            after = g.data.nextAfterId ?? after;
            if (!(g.data.updated || g.data.failed)) break;
          }
          const parts = [`Marked (v${r.version})`, `${regraded} regraded`];
          if (failed) parts.push(`${failed} failed`);
          if (remaining) parts.push(`${remaining} still to regrade: finish in Manage masters`);
          set(idx, { state: failed || remaining ? "failed" : "done", text: parts.join(", ") });
        }
      } catch {
        set(idx, { state: "failed", text: "Network error" });
      }
    }
    setRunning(false);
    setFinished(true);
  }

  const toMark = plan?.totals.toMark ?? 0;
  const tally = {
    ok: rows.filter((r) => r.state === "done").length,
    bad: rows.filter((r) => r.state === "failed").length,
    skipped: rows.filter((r) => r.state === "skipped").length,
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
      >
        <FileCheck2 size={18} />
        Mark all masters as XML
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 p-5">
              <h2 className="text-lg font-semibold text-slate-900">Mark all masters as XML</h2>
              <button type="button" onClick={close} disabled={running} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50">
                <X size={20} />
              </button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-sm">
              <p className="text-slate-500">
                Ticks &quot;Master from SportsCode XML&quot; on every existing check, then regrades its attempts. This writes the live
                database and creates a new master version per check. Nothing runs until you click, and new masters keep their
                current default. If a check is not fully regraded, finish it with Manage masters.
              </p>
              {error && <p className="font-medium text-red-600">{error}</p>}
              {plan && (
                <p className="text-slate-700">
                  {plan.totals.masters} masters: {plan.totals.alreadyMarked} already marked, {plan.totals.toMark} to mark
                  ({plan.totals.attemptsToRegrade} attempts to regrade), {plan.totals.unsupported} cannot be marked.
                </p>
              )}
              {plan && rows.length === 0 && plan.items.length > 0 && (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Check</th>
                        <th className="px-3 py-2">Detail</th>
                        <th className="px-3 py-2">Version</th>
                        <th className="px-3 py-2">Attempts</th>
                        <th className="px-3 py-2">State</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {plan.items.map((i) => (
                        <tr key={i.itemId}>
                          <td className="px-3 py-2 font-medium text-slate-900">{i.title}</td>
                          <td className="px-3 py-2 text-xs text-slate-500">{i.detail}</td>
                          <td className="px-3 py-2">{i.version}</td>
                          <td className="px-3 py-2">{i.attempts}</td>
                          <td className="px-3 py-2 text-xs">{i.state === "unmarked" ? "Will be marked" : "Cannot be marked"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {plan && plan.items.length === 0 && <p className="text-green-700">Nothing to do: every master is already marked.</p>}
              {rows.length > 0 && (
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {rows.map((r) => (
                    <li key={r.itemId} className="flex items-start gap-2 px-3 py-2">
                      {r.state === "running" && <Loader2 size={14} className="mt-0.5 animate-spin text-slate-500" />}
                      {r.state === "done" && <CheckCircle2 size={14} className="mt-0.5 text-green-700" />}
                      <span className="font-medium text-slate-900">{r.title}</span>
                      <span className={`ml-auto text-xs ${r.state === "failed" ? "text-red-600" : "text-slate-500"}`}>
                        {r.state === "pending" ? "Waiting" : r.state === "running" ? "Working" : r.text}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {finished && (
                <p className="font-medium text-slate-800">
                  Done: {tally.ok} succeeded, {tally.bad} failed, {tally.skipped} skipped.
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center justify-end gap-3 border-t border-slate-200 p-5">
              <button type="button" onClick={close} disabled={running} className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                Close
              </button>
              <button
                type="button"
                onClick={dryRun}
                disabled={loading || running}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {loading && <Loader2 size={16} className="animate-spin" />}
                Check what will change
              </button>
              <button
                type="button"
                onClick={apply}
                disabled={!plan || toMark === 0 || running || finished}
                className="inline-flex items-center gap-2 rounded-xl bg-pd-red px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-pd-red-hover disabled:opacity-50"
              >
                {running && <Loader2 size={16} className="animate-spin" />}
                {running ? "Working..." : `Mark ${toMark || ""} master${toMark === 1 ? "" : "s"} and regrade`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
