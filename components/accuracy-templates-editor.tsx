"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Pencil, Plus, Save, Trash2, Upload } from "lucide-react";
import { AccuracyStatPicker } from "@/components/accuracy-stat-picker";
import type { PickerStat } from "@/lib/accuracy/stat-picker";

type Template = { id: string; sport_id: string; name: string; stat_codes: string[] };
type Sport = { id: string; key: string; name: string; statCount: number; templates: Template[] };
type Found = { code: string; name: string; count: number; isNew: boolean };

const inputCls =
  "rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-pd-red focus:outline-none";
const btnCls =
  "inline-flex items-center gap-1.5 rounded-lg bg-pd-red px-3 py-2 text-sm font-semibold text-white transition hover:bg-pd-red-hover disabled:opacity-50";
const ghostCls =
  "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 disabled:opacity-50";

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

// Manage each sport's category templates: the stats a template grades, chosen
// once from that sport's stat list and shared by every round.
export function AccuracyTemplatesEditor() {
  const t = useTranslations("accuracyBuilder");
  const [sports, setSports] = useState<Sport[]>([]);
  const [sportId, setSportId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [stats, setStats] = useState<PickerStat[]>([]);
  const [draft, setDraft] = useState<string[]>([]);
  const [newSport, setNewSport] = useState("");
  const [newTemplate, setNewTemplate] = useState("");
  const [found, setFound] = useState<{ file: File; rows: Found[] } | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const sport = sports.find((s) => s.id === sportId);
  const template = sport?.templates.find((x) => x.id === templateId);

  async function load(keepSport?: string) {
    const r = await call("/api/admin/accuracy/sports");
    if (!r.ok) {
      setError(String(r.data.error ?? t("loadError")));
      return;
    }
    const list = (r.data.sports as Sport[]) ?? [];
    setSports(list);
    setSportId((cur) => keepSport ?? (list.some((s) => s.id === cur) ? cur : (list[0]?.id ?? "")));
  }

  async function loadStats(id: string) {
    if (!id) {
      setStats([]);
      return;
    }
    const r = await call(`/api/admin/accuracy/sport-stats?sport_id=${id}`);
    if (r.ok) setStats((r.data.stats as PickerStat[]) ?? []);
    else setError(String(r.data.error ?? t("loadError")));
  }

  useEffect(() => {
    // Initial fetch of the sports and their templates.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Reload the stat list when the sport changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadStats(sportId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sportId]);

  function pickTemplate(x: Template | undefined) {
    setTemplateId(x?.id ?? "");
    setDraft(x?.stat_codes ?? []);
    setNotice("");
  }

  async function run(fn: () => Promise<{ ok: boolean; data: Record<string, unknown> }>) {
    setBusy(true);
    setError("");
    setNotice("");
    const res = await fn();
    if (!res.ok) setError(String(res.data.error ?? t("saveError")));
    await load();
    setBusy(false);
    return res;
  }

  async function readFile(file: File, save: boolean) {
    setBusy(true);
    setError("");
    setNotice("");
    const fd = new FormData();
    fd.append("file", file);
    fd.append("sport_id", sportId);
    if (save) fd.append("save", "1");
    const res = await call("/api/admin/accuracy/stats-from-json", { method: "POST", body: fd });
    if (!res.ok) {
      setError(String(res.data.error ?? t("saveError")));
    } else if (save) {
      setFound(null);
      setNotice(t("statsAdded", { count: Number(res.data.added ?? 0) }));
      await loadStats(sportId);
      await load();
    } else {
      setFound({ file, rows: (res.data.found as Found[]) ?? [] });
    }
    setBusy(false);
  }

  const newRows = found?.rows.filter((r) => r.isNew) ?? [];

  return (
    <section className="space-y-6">
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm font-medium text-slate-700">
          {t("sport")}
          <select
            className={`${inputCls} mt-1 block min-w-48`}
            value={sportId}
            onChange={(e) => {
              setSportId(e.target.value);
              pickTemplate(undefined);
              setFound(null);
            }}
          >
            {sports.length === 0 && <option value="">{t("noSports")}</option>}
            {sports.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center gap-2">
          <input
            className={inputCls}
            placeholder={t("sportName")}
            value={newSport}
            onChange={(e) => setNewSport(e.target.value)}
          />
          <button
            className={ghostCls}
            disabled={busy || !newSport.trim()}
            onClick={async () => {
              const res = await run(() => call("/api/admin/accuracy/sports", json("POST", { name: newSport })));
              if (res.ok) {
                setNewSport("");
                const created = (res.data.sport as { id: string } | undefined)?.id;
                if (created) await load(created);
              }
            }}
          >
            <Plus size={14} /> {t("addSport")}
          </button>
        </div>
      </div>

      {sport && (
        <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
          <div className="space-y-3">
            <h2 className="text-lg font-semibold text-slate-900">{t("templates")}</h2>
            {sport.templates.length === 0 && <p className="text-sm text-slate-500">{t("noTemplates")}</p>}
            <ul className="space-y-1.5">
              {sport.templates.map((x) => (
                <li key={x.id}>
                  <button
                    className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-sm ${
                      x.id === templateId
                        ? "border-pd-red bg-pd-red/5 font-semibold text-slate-900"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                    onClick={() => pickTemplate(x)}
                  >
                    <span>{x.name}</span>
                    <span className="text-xs text-slate-400">{x.stat_codes.length}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex items-center gap-2">
              <input
                className={`${inputCls} min-w-0 flex-1`}
                placeholder={t("templateName")}
                value={newTemplate}
                onChange={(e) => setNewTemplate(e.target.value)}
              />
              <button
                className={btnCls}
                disabled={busy || !newTemplate.trim()}
                onClick={async () => {
                  const res = await run(() =>
                    call("/api/admin/accuracy/templates", json("POST", { sport_id: sport.id, name: newTemplate }))
                  );
                  if (res.ok) {
                    setNewTemplate("");
                    pickTemplate(res.data.template as Template);
                  }
                }}
              >
                <Plus size={14} /> {t("addTemplate")}
              </button>
            </div>
          </div>

          <div className="space-y-4">
            {!template ? (
              <p className="text-sm text-slate-500">{t("chooseTemplate")}</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-semibold text-slate-900">
                    {sport.name} / {template.name}
                  </h2>
                  <div className="flex gap-1">
                    <button
                      className={ghostCls}
                      disabled={busy}
                      onClick={() => {
                        const next = window.prompt(t("renameTemplate"), template.name)?.trim();
                        if (next && next !== template.name) {
                          run(() =>
                            call("/api/admin/accuracy/templates", json("PUT", { id: template.id, name: next }))
                          );
                        }
                      }}
                    >
                      <Pencil size={14} /> {t("renameTemplate")}
                    </button>
                    <button
                      className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                      disabled={busy}
                      onClick={async () => {
                        if (!window.confirm(t("confirmDelete"))) return;
                        const res = await run(() =>
                          call(`/api/admin/accuracy/templates?id=${template.id}`, { method: "DELETE" })
                        );
                        if (res.ok) pickTemplate(undefined);
                      }}
                    >
                      <Trash2 size={14} /> {t("deleteTemplate")}
                    </button>
                  </div>
                </div>
                <p className="text-xs text-slate-500">{t("templateNote")}</p>
                {draft.length === 0 && <p className="text-xs text-amber-700">{t("emptyTemplateNote")}</p>}
                <h3 className="text-sm font-semibold text-slate-700">{t("statsHeading")}</h3>
                <AccuracyStatPicker stats={stats} value={draft} onChange={setDraft} disabled={busy} />
                <div className="flex items-center gap-3">
                  <button
                    className={btnCls}
                    disabled={busy}
                    onClick={async () => {
                      const res = await run(() =>
                        call("/api/admin/accuracy/templates", json("PUT", { id: template.id, stat_codes: draft }))
                      );
                      if (res.ok) setNotice(t("saved"));
                    }}
                  >
                    <Save size={14} /> {t("save")}
                  </button>
                  {notice && <span className="text-sm text-green-700">{notice}</span>}
                </div>
              </>
            )}

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <h3 className="text-sm font-semibold text-slate-700">{t("addFromMaster")}</h3>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <label className={`${ghostCls} cursor-pointer bg-white ring-1 ring-slate-200`}>
                  <Upload size={14} /> {t("chooseMasterFile")}
                  <input
                    type="file"
                    accept=".json,.txt,application/json"
                    className="hidden"
                    disabled={busy}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) readFile(f, false);
                      e.target.value = "";
                    }}
                  />
                </label>
                {found && (
                  <>
                    <span className="text-sm text-slate-600">
                      {newRows.length === 0
                        ? t("noNewStats")
                        : t("newStatsFound", { count: newRows.length })}
                    </span>
                    {newRows.length > 0 && (
                      <button className={btnCls} disabled={busy} onClick={() => readFile(found.file, true)}>
                        {t("addNewStats")}
                      </button>
                    )}
                  </>
                )}
              </div>
              {newRows.length > 0 && (
                <ul className="mt-3 max-h-40 overflow-y-auto text-sm text-slate-700">
                  {newRows.map((r) => (
                    <li key={r.code}>
                      {r.name} <span className="text-xs text-slate-400">({r.code})</span>
                    </li>
                  ))}
                </ul>
              )}
              {!template && notice && <p className="mt-2 text-sm text-green-700">{notice}</p>}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}