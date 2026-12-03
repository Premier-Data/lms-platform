"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Loader2, RefreshCw } from "lucide-react";

type DirUser = { id: string; email: string; full_name: string; role: string; status: string };
type Cell = { status: string; completed_at: string | null };
type PathData = {
  id: string;
  title: string;
  courses: { course_id: string; title: string }[];
  learners: { user_id: string }[];
  cells: Record<string, Cell>;
};

function fmtDate(iso: string) {
  const d = new Date(iso);
  const base = d.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short" }).replace(",", "");
  return d.getFullYear() === new Date().getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

const toInput = (iso: string | null) => {
  const d = iso ? new Date(iso) : new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export default function ActivityPathTables({ users }: { users: DirUser[] }) {
  const [paths, setPaths] = useState<PathData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [edit, setEdit] = useState<{ courseId: string; userId: string; date: string } | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/activity/paths");
    const data = await res.json().catch(() => ({}));
    setError(res.ok ? "" : data.error || "Couldn't load learning path tables.");
    if (res.ok) setPaths(data.paths ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const byId = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const nameOf = (u: DirUser) => u.full_name || u.email;

  const save = async (clear: boolean) => {
    if (!edit) return;
    setSaving(true);
    setEditError("");
    // Noon local, but never later than now so today's date is not rejected as "in the future" before noon.
    const noon = new Date(`${edit.date}T12:00:00`);
    const completed_at = clear ? null : new Date(Math.min(noon.getTime(), Date.now())).toISOString();
    const res = await fetch("/api/admin/activity/paths", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: edit.userId, course_id: edit.courseId, completed_at }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setEditError(data.error || "Couldn't save.");
      return;
    }
    setEdit(null);
    await load();
  };

  return (
    <section className="mt-10">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-xl font-bold text-slate-900">Learning path progress</h2>
        <div className="flex gap-2">
          <button
            onClick={() => setOpen(new Set(paths.map((p) => p.id)))}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
          >
            Expand all
          </button>
          <button
            onClick={() => setOpen(new Set())}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
          >
            Collapse all
          </button>
          <button
            onClick={load}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </div>
      <p className="mb-4 text-sm text-slate-500">
        Course completion dates for everyone allocated each path (all time). Click a cell to set or change a date.
      </p>
      {error && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">{error}</div>
      )}
      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="animate-spin text-slate-400" size={24} />
        </div>
      ) : (
        <div className="space-y-6">
          {paths.map((p) => {
            const learners = p.learners
              .map((l) => byId.get(l.user_id))
              .filter((u): u is DirUser => !!u && u.status !== "archived" && u.role === "learner")
              .sort((a, b) => nameOf(a).toLowerCase().localeCompare(nameOf(b).toLowerCase()));
            const isOpen = open.has(p.id);
            return (
              <div key={p.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() =>
                    setOpen((prev) => {
                      const next = new Set(prev);
                      if (next.has(p.id)) next.delete(p.id);
                      else next.add(p.id);
                      return next;
                    })
                  }
                  className={`flex w-full items-center gap-2 bg-slate-50 px-4 py-3 text-left hover:bg-slate-100 ${isOpen ? "border-b border-slate-200" : ""}`}
                >
                  {isOpen ? <ChevronDown size={16} className="text-slate-500" /> : <ChevronRight size={16} className="text-slate-500" />}
                  <h3 className="font-semibold text-slate-900">
                    {p.title}{" "}
                    <span className="text-sm font-normal text-slate-500">
                      ({learners.length} learner{learners.length === 1 ? "" : "s"})
                    </span>
                  </h3>
                </button>
                {!isOpen ? null : p.courses.length === 0 ? (
                  <p className="px-4 py-6 text-sm text-slate-400">No courses in this path.</p>
                ) : learners.length === 0 ? (
                  <p className="px-4 py-6 text-sm text-slate-400">No learners allocated.</p>
                ) : (
                  <div className="max-h-[65vh] overflow-auto">
                    <table className="w-full whitespace-nowrap text-left text-sm">
                      <thead className="sticky top-0 z-20 border-b border-slate-200 bg-slate-50 text-slate-700">
                        <tr>
                          <th className="sticky left-0 z-30 w-16 bg-slate-50 px-4 py-3 font-semibold">Order</th>
                          <th className="sticky left-16 z-30 min-w-[220px] bg-slate-50 px-4 py-3 font-semibold">Course</th>
                          {learners.map((u) => (
                            <th key={u.id} className="px-4 py-3 font-semibold" title={u.email}>
                              {nameOf(u)}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {p.courses.map((c, i) => (
                          <tr key={c.course_id}>
                            <td className="sticky left-0 z-10 bg-white px-4 py-2 text-slate-500">{i + 1}</td>
                            <td className="sticky left-16 z-10 bg-white px-4 py-2 font-medium text-slate-900">{c.title}</td>
                            {learners.map((u) => {
                              const cell = p.cells[`${c.course_id}:${u.id}`];
                              const done = cell?.status === "completed";
                              const prog = cell?.status === "in_progress";
                              const editing = edit?.courseId === c.course_id && edit.userId === u.id;
                              return (
                                <td
                                  key={u.id}
                                  className={`p-0 ${done ? "bg-green-100 text-green-800" : prog ? "bg-amber-50 text-amber-700" : ""}`}
                                >
                                  {editing ? (
                                    <div className="space-y-1 p-2">
                                      <input
                                        type="date"
                                        value={edit.date}
                                        max={toInput(null)}
                                        onChange={(e) => setEdit({ ...edit, date: e.target.value })}
                                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                                      />
                                      <div className="flex gap-1">
                                        <button
                                          disabled={saving || !edit.date}
                                          onClick={() => save(false)}
                                          className="rounded-lg bg-pd-red px-2 py-1 text-xs font-semibold text-white disabled:opacity-50"
                                        >
                                          {saving ? "Saving…" : "Save"}
                                        </button>
                                        {(done || cell?.completed_at) && (
                                          <button
                                            disabled={saving}
                                            onClick={() => save(true)}
                                            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 disabled:opacity-50"
                                          >
                                            Clear
                                          </button>
                                        )}
                                        <button
                                          disabled={saving}
                                          onClick={() => setEdit(null)}
                                          className="rounded-lg px-2 py-1 text-xs text-slate-600"
                                        >
                                          Cancel
                                        </button>
                                      </div>
                                      {editError && <p className="text-xs text-red-600">{editError}</p>}
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={!cell}
                                      onClick={() => {
                                        setEditError("");
                                        setEdit({ courseId: c.course_id, userId: u.id, date: toInput(cell?.completed_at ?? null) });
                                      }}
                                      className="block h-full w-full min-h-[36px] px-4 py-2 text-left disabled:cursor-default"
                                      title={cell ? "Set or change completion date" : "Not allocated"}
                                    >
                                      {done && cell.completed_at ? fmtDate(cell.completed_at) : prog ? "In progress" : ""}
                                    </button>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
          {paths.length === 0 && !error && <p className="text-sm text-slate-400">No learning paths.</p>}
        </div>
      )}
    </section>
  );
}
