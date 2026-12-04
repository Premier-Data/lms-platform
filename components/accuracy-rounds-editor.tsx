"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";

type Round = { id: string; name: string; position: number };

const inputCls =
  "rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-pd-red focus:outline-none";
const btnCls =
  "inline-flex items-center gap-1.5 rounded-lg bg-pd-red px-3 py-2 text-sm font-semibold text-white transition hover:bg-pd-red-hover disabled:opacity-50";
const iconBtn =
  "rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30";

async function call(url: string, init?: RequestInit): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

// Rounds are labels that group items (Round 1, Round 2 ...). They have no stats.
export function AccuracyRoundsEditor() {
  const t = useTranslations("accuracyBuilder");
  const [rounds, setRounds] = useState<Round[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    const r = await call("/api/admin/accuracy/rounds");
    if (r.ok) setRounds((r.data.rounds as Round[]) ?? []);
    else setError(String(r.data.error ?? t("loadError")));
  }

  useEffect(() => {
    // Initial fetch of the rounds.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function run(fn: () => Promise<{ ok: boolean; data: Record<string, unknown> }>) {
    setBusy(true);
    setError("");
    const res = await fn();
    if (!res.ok) setError(String(res.data.error ?? t("saveError")));
    await load();
    setBusy(false);
  }

  // Swap positions with the neighbour, using list order so equal positions still move.
  function move(index: number, delta: number) {
    const other = rounds[index + delta];
    const mine = rounds[index];
    if (!other || !mine) return;
    const reordered = [...rounds];
    reordered[index] = other;
    reordered[index + delta] = mine;
    return run(async () => {
      for (let i = 0; i < reordered.length; i++) {
        if (reordered[i].position === i) continue;
        const r = await call(
          "/api/admin/accuracy/rounds",
          json("PUT", { type: "round", id: reordered[i].id, position: i })
        );
        if (!r.ok) return r;
      }
      return { ok: true, data: {} };
    });
  }

  return (
    <section className="space-y-4">
      <p className="text-sm text-slate-500">{t("roundsAreLabels")}</p>
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}
      {rounds.length === 0 && <p className="text-sm text-slate-500">{t("noRounds")}</p>}
      <ul className="space-y-2">
        {rounds.map((r, i) => (
          <li key={r.id} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2">
            <input
              className={`${inputCls} flex-1`}
              defaultValue={r.name}
              disabled={busy}
              onBlur={(e) => {
                const next = e.target.value.trim();
                if (next && next !== r.name) {
                  run(() => call("/api/admin/accuracy/rounds", json("PUT", { type: "round", id: r.id, name: next })));
                } else {
                  e.target.value = r.name;
                }
              }}
            />
            <button className={iconBtn} disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label={t("moveUp")}>
              <ArrowUp size={16} />
            </button>
            <button
              className={iconBtn}
              disabled={busy || i === rounds.length - 1}
              onClick={() => move(i, 1)}
              aria-label={t("moveDown")}
            >
              <ArrowDown size={16} />
            </button>
            <button
              className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
              disabled={busy}
              aria-label={t("deleteRound")}
              onClick={() => {
                if (!window.confirm(t("confirmDelete"))) return;
                run(() => call(`/api/admin/accuracy/rounds?type=round&id=${r.id}`, { method: "DELETE" }));
              }}
            >
              <Trash2 size={16} />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2">
        <input
          className={inputCls}
          placeholder={t("roundName")}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          className={btnCls}
          disabled={busy || !name.trim()}
          onClick={async () => {
            await run(() => call("/api/admin/accuracy/rounds", json("POST", { action: "create_round", name })));
            setName("");
          }}
        >
          <Plus size={14} /> {t("addRound")}
        </button>
      </div>
    </section>
  );
}