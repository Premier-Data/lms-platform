"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Copy, Loader2, Plus, Trash2, Upload, X } from "lucide-react";

type Category = { id: string; round_id: string; name: string; stats: string[] };
type Round = { id: string; name: string; categories: Category[] };
const inputCls =
  "rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-pd-red focus:outline-none";
const btnCls =
  "inline-flex items-center gap-1.5 rounded-lg bg-pd-red px-3 py-2 text-sm font-semibold text-white transition hover:bg-pd-red-hover disabled:opacity-50";
const ghostCls =
  "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100";

async function call(url: string, init?: RequestInit): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

export function AccuracyStructureEditor() {
  const [rounds, setRounds] = useState<Round[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [newRound, setNewRound] = useState("");
  const [newCategory, setNewCategory] = useState<Record<string, string>>({});
  const [statInput, setStatInput] = useState<Record<string, string>>({});
  // Stat names loaded from a JSON file, per category, for the picker.
  const [loaded, setLoaded] = useState<Record<string, string[]>>({});

  async function load() {
    const r = await call("/api/admin/accuracy/rounds");
    if (r.ok) setRounds((r.data.rounds as Round[]) ?? []);
    else setError(String(r.data.error ?? "Could not load rounds. Has migration 007 been run?"));
    setLoading(false);
  }

  useEffect(() => {
    // Initial fetch of the rounds and categories.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function run(fn: () => Promise<{ ok: boolean; data: Record<string, unknown> }>) {
    setBusy(true);
    setError("");
    const res = await fn();
    if (!res.ok) setError(String(res.data.error ?? "Request failed"));
    await load();
    setBusy(false);
    return res;
  }

  const post = (body: unknown) =>
    call("/api/admin/accuracy/rounds", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  const saveStats = (cat: Category, stats: string[]) =>
    run(() =>
      call("/api/admin/accuracy/rounds", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "category", id: cat.id, stats }),
      })
    );

  async function loadStatsFromFile(cat: Category, file: File) {
    setBusy(true);
    setError("");
    const fd = new FormData();
    fd.append("file", file);
    const res = await call("/api/admin/accuracy/stats-from-json", { method: "POST", body: fd });
    if (res.ok) setLoaded((l) => ({ ...l, [cat.id]: res.data.stats as string[] }));
    else setError(String(res.data.error ?? "Could not read stats"));
    setBusy(false);
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="animate-spin text-slate-400" size={28} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div>
        <Link href="/admin/accuracy" className={ghostCls}>
          <ArrowLeft size={16} /> Back to Accuracy Builder
        </Link>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">
          Rounds and categories
        </h1>
        <div className="mt-3 h-1 w-12 rounded-full bg-pd-red" />
        <p className="mt-4 text-slate-500">
          Rounds and stat categories are shared by all specific stat checks. Each check compares
          only the stats in its category.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Rounds and categories */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">Rounds and stat categories</h2>
        {rounds.map((round) => (
          <div key={round.id} className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-slate-900">{round.name}</h3>
              <div className="flex gap-1">
                <button
                  className={ghostCls}
                  disabled={busy}
                  onClick={() => run(() => post({ action: "copy_round", round_id: round.id }))}
                >
                  <Copy size={14} /> Copy round
                </button>
                <button
                  className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  disabled={busy}
                  onClick={() =>
                    run(() =>
                      call(`/api/admin/accuracy/rounds?type=round&id=${round.id}`, { method: "DELETE" })
                    )
                  }
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>

            <div className="mt-4 space-y-3">
              {round.categories.map((cat) => (
                <div key={cat.id} className="rounded-xl bg-slate-50 p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-slate-800">{cat.name}</span>
                    <button
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      disabled={busy}
                      onClick={() =>
                        run(() =>
                          call(`/api/admin/accuracy/rounds?type=category&id=${cat.id}`, { method: "DELETE" })
                        )
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {cat.stats.length === 0 && (
                      <span className="text-xs text-slate-400">
                        No stats yet. A specific stat check in this category compares the whole game until stats are added.
                      </span>
                    )}
                    {cat.stats.map((s) => (
                      <span
                        key={s}
                        className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs text-slate-700 ring-1 ring-slate-200"
                      >
                        {s}
                        <button
                          disabled={busy}
                          onClick={() => saveStats(cat, cat.stats.filter((x) => x !== s))}
                          aria-label={`Remove ${s}`}
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input
                      className={inputCls}
                      placeholder="Type a stat name"
                      value={statInput[cat.id] ?? ""}
                      onChange={(e) => setStatInput((m) => ({ ...m, [cat.id]: e.target.value }))}
                    />
                    <button
                      className={ghostCls}
                      disabled={busy || !(statInput[cat.id] ?? "").trim()}
                      onClick={async () => {
                        await saveStats(cat, [...cat.stats, statInput[cat.id]]);
                        setStatInput((m) => ({ ...m, [cat.id]: "" }));
                      }}
                    >
                      Add stat
                    </button>
                    <label className={`${ghostCls} cursor-pointer`}>
                      <Upload size={14} /> Load stats from JSON
                      <input
                        type="file"
                        accept=".json,application/json"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) loadStatsFromFile(cat, f);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </div>
                  {loaded[cat.id] && (
                    <div className="mt-3 max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
                      <div className="flex flex-wrap gap-1.5">
                        {loaded[cat.id].map((s) => {
                          const on = cat.stats.some((x) => x.toLowerCase() === s.toLowerCase());
                          return (
                            <button
                              key={s}
                              disabled={busy}
                              onClick={() =>
                                saveStats(
                                  cat,
                                  on
                                    ? cat.stats.filter((x) => x.toLowerCase() !== s.toLowerCase())
                                    : [...cat.stats, s]
                                )
                              }
                              className={`rounded-full px-2.5 py-1 text-xs ${
                                on ? "bg-pd-red text-white" : "bg-slate-100 text-slate-700"
                              }`}
                            >
                              {s}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ))}
              <div className="flex items-center gap-2">
                <input
                  className={inputCls}
                  placeholder="New category (e.g. Scoring)"
                  value={newCategory[round.id] ?? ""}
                  onChange={(e) => setNewCategory((m) => ({ ...m, [round.id]: e.target.value }))}
                />
                <button
                  className={btnCls}
                  disabled={busy || !(newCategory[round.id] ?? "").trim()}
                  onClick={async () => {
                    await run(() =>
                      post({ action: "create_category", round_id: round.id, name: newCategory[round.id] })
                    );
                    setNewCategory((m) => ({ ...m, [round.id]: "" }));
                  }}
                >
                  <Plus size={14} /> Category
                </button>
              </div>
            </div>
          </div>
        ))}
        <div className="flex items-center gap-2">
          <input
            className={inputCls}
            placeholder="New round (e.g. Round 1)"
            value={newRound}
            onChange={(e) => setNewRound(e.target.value)}
          />
          <button
            className={btnCls}
            disabled={busy || !newRound.trim()}
            onClick={async () => {
              await run(() => post({ action: "create_round", name: newRound }));
              setNewRound("");
            }}
          >
            <Plus size={14} /> Round
          </button>
        </div>
      </section>
    </div>
  );
}
