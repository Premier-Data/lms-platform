"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, FileJson, Loader2, Upload, X } from "lucide-react";
import type { RowOutcome } from "@/lib/accuracy/master-import";
export type MasterImportCheck = {
  id: string;
  title: string;
  /** Sport, round and category, for telling similar checks apart. */
  detail: string;
  masterFileName: string | null;
};
type RowState = {
  fileName: string;
  text: string;
  pasting: boolean;
  confirmReplace: boolean;
  xmlWindow: boolean;
  checking: boolean;
  outcome: RowOutcome | null;
};
const EMPTY: RowState = { fileName: "", text: "", pasting: false, confirmReplace: false, xmlWindow: false, checking: false, outcome: null };
async function send(mode: "check" | "save", row: { itemId: string; fileName: string; text: string; confirmReplace: boolean; xmlWindow: boolean }) {
  try {
    const res = await fetch("/api/admin/accuracy/masters/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode, rows: [row] }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { itemId: row.itemId, fileName: row.fileName, status: "failed", reason: body.error || `Request failed (${res.status})` } as RowOutcome;
    return (body.rows as RowOutcome[])[0];
  } catch {
    return { itemId: row.itemId, fileName: row.fileName, status: "failed", reason: "Network error" } as RowOutcome;
  }
}
/** Button + dialog: a table with one row per accuracy check, master JSON entered by hand on each row. */
export function AccuracyMasterImportButton({ checks }: { checks: MasterImportCheck[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [filter, setFilter] = useState("");
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const get = (id: string): RowState => rows[id] ?? EMPTY;
  const patch = (id: string, p: Partial<RowState>) => setRows((r) => ({ ...r, [id]: { ...(r[id] ?? EMPTY), ...p } }));
  function close() {
    const refresh = saved;
    setOpen(false);
    setRows({});
    setFilter("");
    setProgress("");
    setSaved(false);
    if (refresh) router.refresh();
  }
  async function setJson(id: string, fileName: string, text: string, xmlWindow = get(id).xmlWindow) {
    if (!text.trim()) {
      patch(id, { ...EMPTY, pasting: get(id).pasting, xmlWindow });
      return;
    }
    patch(id, { fileName, text, confirmReplace: false, xmlWindow, checking: true, outcome: null });
    const outcome = await send("check", { itemId: id, fileName, text, confirmReplace: false, xmlWindow });
    patch(id, { checking: false, outcome });
  }
  async function loadFile(id: string, file: File | undefined) {
    if (!file) return;
    try {
      await setJson(id, file.name, await file.text());
    } catch {
      patch(id, { outcome: { itemId: id, fileName: file.name, status: "invalid", reason: "Couldn't read that file" } });
    }
  }
  const willWrite = (id: string) => {
    const s = get(id);
    const st = s.outcome?.status;
    return st === "valid" || (st === "will_replace" && s.confirmReplace);
  };
  const toSave = checks.filter((c) => willWrite(c.id));
  async function saveAll() {
    setSaving(true);
    const todo = [...toSave];
    for (let i = 0; i < todo.length; i++) {
      const c = todo[i];
      const s = get(c.id);
      setProgress(`Saving ${i + 1} of ${todo.length}: ${c.title}`);
      const outcome = await send("save", { itemId: c.id, fileName: s.fileName, text: s.text, confirmReplace: s.confirmReplace, xmlWindow: s.xmlWindow });
      patch(c.id, { outcome });
      if (outcome.status === "saved") setSaved(true);
    }
    setProgress("");
    setSaving(false);
  }
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? checks.filter((c) => `${c.title} ${c.detail}`.toLowerCase().includes(q)) : checks;
  }, [checks, filter]);
  const statusCell = (c: MasterImportCheck) => {
    const s = get(c.id);
    const o = s.outcome;
    if (s.checking) return <span className="inline-flex items-center gap-1 text-slate-500"><Loader2 size={13} className="animate-spin" />Checking</span>;
    if (!o) return <span className="text-slate-400">No file</span>;
    if (o.status === "saved") return <span className="inline-flex items-center gap-1 font-medium text-green-700"><CheckCircle2 size={13} />Saved</span>;
    if (o.status === "failed") return <span className="font-medium text-red-600">Failed: {o.reason}</span>;
    if (o.status === "invalid") return <span className="font-medium text-red-600">Invalid: {o.reason}</span>;
    if (o.status === "valid") return <span className="font-medium text-green-700">Valid, {o.eventCount} events</span>;
    return (
      <label className="flex items-start gap-1.5 font-medium text-amber-700">
        <input type="checkbox" className="mt-0.5" checked={s.confirmReplace} disabled={saving} onChange={(e) => patch(c.id, { confirmReplace: e.target.checked })} />
        <span>Will replace {o.currentFile}. Tick to confirm.</span>
      </label>
    );
  };
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
      >
        <FileJson size={18} />
        Import master JSON
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 p-5">
              <h2 className="text-lg font-semibold text-slate-900">Import master JSON</h2>
              <button type="button" onClick={close} disabled={saving} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50">
                <X size={20} />
              </button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              <p className="text-sm text-slate-500">
                Add master JSON to each check yourself: choose a file, drop a file on the row or paste the JSON.
                Nothing is matched by id or file name. Nothing is saved until you press Save.
              </p>
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter checks"
                className="w-full max-w-sm rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Check</th>
                      <th className="px-3 py-2">Master now</th>
                      <th className="px-3 py-2">Master JSON</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {shown.map((c) => {
                      const s = get(c.id);
                      return (
                        <tr
                          key={c.id}
                          className={`align-top ${dragId === c.id ? "bg-blue-50" : ""}`}
                          onDragOver={(e) => {
                            e.preventDefault();
                            setDragId(c.id);
                          }}
                          onDragLeave={() => setDragId((d) => (d === c.id ? null : d))}
                          onDrop={(e) => {
                            e.preventDefault();
                            setDragId(null);
                            if (!saving) void loadFile(c.id, e.dataTransfer.files[0]);
                          }}
                        >
                          <td className="px-3 py-2">
                            <p className="font-medium text-slate-900">{c.title}</p>
                            {c.detail && <p className="text-xs text-slate-400">{c.detail}</p>}
                          </td>
                          <td className="px-3 py-2 text-xs">
                            {c.masterFileName ? (
                              <span className="text-green-700">Ready ({c.masterFileName})</span>
                            ) : (
                              <span className="text-amber-600">No master JSON yet</span>
                            )}
                          </td>
                          <td className="min-w-64 px-3 py-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">
                                <Upload size={13} />
                                Choose file
                                <input
                                  type="file"
                                  accept=".json,application/json"
                                  className="hidden"
                                  disabled={saving}
                                  onChange={(e) => {
                                    void loadFile(c.id, e.target.files?.[0]);
                                    e.target.value = "";
                                  }}
                                />
                              </label>
                              <button type="button" disabled={saving} onClick={() => patch(c.id, { pasting: !s.pasting })} className="text-xs font-medium text-slate-600 underline">
                                {s.pasting ? "Hide paste box" : "Paste JSON"}
                              </button>
                              {s.text && (
                                <button type="button" disabled={saving} onClick={() => void setJson(c.id, "", "")} className="text-xs text-slate-400 hover:text-slate-700">
                                  Clear
                                </button>
                              )}
                              {s.fileName && <span className="truncate text-xs text-slate-500">{s.fileName}</span>}
                            </div>
                            <label className="mt-2 flex items-center gap-1.5 text-xs text-slate-600">
                              <input
                                type="checkbox"
                                checked={s.xmlWindow}
                                disabled={saving}
                                onChange={(e) => patch(c.id, { xmlWindow: e.target.checked })}
                              />
                              Master from SportsCode XML (per-stat windows)
                            </label>
                            {s.pasting && (
                              <textarea
                                value={s.text}
                                disabled={saving}
                                onChange={(e) => patch(c.id, { text: e.target.value, fileName: "pasted.json", outcome: null, confirmReplace: false })}
                                onBlur={(e) => {
                                  if (e.target.value.trim() && !get(c.id).outcome) void setJson(c.id, "pasted.json", e.target.value);
                                }}
                                rows={3}
                                placeholder="Paste master JSON here"
                                className="mt-2 w-full rounded-lg border border-slate-300 p-2 font-mono text-xs"
                              />
                            )}
                          </td>
                          <td className="min-w-56 px-3 py-2 text-xs">{statusCell(c)}</td>
                        </tr>
                      );
                    })}
                    {shown.length === 0 && (
                      <tr>
                        <td colSpan={4} className="px-3 py-6 text-center text-sm text-slate-400">
                          No checks match that filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {toSave.length === 0 && Object.values(rows).some((r) => r.outcome?.status === "will_replace") && (
                <p className="flex items-center gap-2 text-xs text-amber-600">
                  <AlertCircle size={14} />
                  Rows that will replace a master are skipped until you tick their confirm box.
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center justify-end gap-3 border-t border-slate-200 p-5">
              {progress && <span className="mr-auto truncate text-xs text-slate-500">{progress}</span>}
              <button type="button" onClick={close} disabled={saving} className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                Close
              </button>
              <button
                type="button"
                onClick={saveAll}
                disabled={toSave.length === 0 || saving}
                className="inline-flex items-center gap-2 rounded-xl bg-pd-red px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-pd-red-hover disabled:opacity-50"
              >
                {saving && <Loader2 size={16} className="animate-spin" />}
                {saving ? "Saving..." : `Save ${toSave.length || ""} master${toSave.length === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
