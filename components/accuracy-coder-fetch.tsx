"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CloudDownload, Loader2, Search } from "lucide-react";

type Fixture = {
  uid: number;
  competitionName: string;
  sport: string;
  round: string | null;
  date: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number | null;
  awayScore: number | null;
  eventCount: number;
};

type Preview = {
  fixture: Fixture;
  session: { id: string; name: string | null; sessionCount: number };
  file_name: string;
  events: number;
  stats: { code: string; name: string; count: number }[];
  periods: { period: number; events: number; offset: number }[];
  skipped_unknown_team: number;
  window_lead_seconds: number;
  will_replace: boolean;
  current_file: string | null;
};

const input =
  "mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-pd-red focus:outline-none";
const btn =
  "inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50";

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return isoDay(d);
};

/** Fetch the check's master from the Premier Data Coder API: pick a fixture, preview, confirm, save. */
export function AccuracyCoderFetch({
  itemId,
  fixtureUid,
  hasMaster,
}: {
  itemId: string;
  fixtureUid: number | null;
  hasMaster: boolean;
}) {
  const router = useRouter();
  const t = useTranslations("accuracyBuilder");
  const today = isoDay(new Date());
  const [uid, setUid] = useState(fixtureUid ? String(fixtureUid) : "");
  const [from, setFrom] = useState(addDays(today, -14));
  const [lastDay, setLastDay] = useState(today);
  const [sport, setSport] = useState("");
  const [search, setSearch] = useState("");
  const [fixtures, setFixtures] = useState<Fixture[] | null>(null);
  const [finding, setFinding] = useState(false);
  const [busy, setBusy] = useState<"preview" | "save" | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  async function find() {
    setFinding(true);
    setError("");
    const q = new URLSearchParams({ from, to: addDays(lastDay, 1) });
    if (sport) q.set("sport", sport);
    const res = await fetch(`/api/admin/accuracy/coder/fixtures?${q.toString()}`);
    const data = await res.json().catch(() => ({}));
    setFinding(false);
    if (!res.ok) {
      setError((data.error as string) ?? t("cfFailed"));
      return;
    }
    setFixtures(data.fixtures as Fixture[]);
  }

  async function call(mode: "preview" | "save", fixtureUid: string = uid) {
    setBusy(mode);
    setError("");
    setNote("");
    try {
      const res = await fetch("/api/admin/accuracy/masters/coder-fetch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item_id: itemId, fixture_uid: Number(fixtureUid), mode, confirm_replace: confirm }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (mode === "preview") setPreview(null);
        setError(typeof data.error === "string" && data.error ? data.error : `${t("cfFailed")} (${res.status})`);
        return;
      }
      if (mode === "preview") {
        setPreview(data as Preview);
        setConfirm(false);
        return;
      }
      setPreview(null);
      setConfirm(false);
      setNote([t("cfSaved", { file: String(data.file_name ?? ""), count: Number(data.events ?? 0) }), data.note].filter(Boolean).join(" "));
      router.refresh();
    } catch {
      setError(t("cfFailed"));
    } finally {
      setBusy(null);
    }
  }
  function pick(f: Fixture) {
    const id = String(f.uid);
    setUid(id);
    setPreview(null);
    setConfirm(false);
    void call("preview", id);
  }
  const needle = search.trim().toLowerCase();
  const shown = (fixtures ?? []).filter(
    (f) =>
      !needle ||
      `${f.uid} ${f.homeTeam} ${f.awayTeam} ${f.competitionName} ${f.round ?? ""}`.toLowerCase().includes(needle)
  );
  const uidValid = /^\d+$/.test(uid.trim()) && Number(uid) > 0;
  const canSave = preview && (!preview.will_replace || confirm);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6">
      <h2 className="text-lg font-semibold text-slate-900">{t("cfTitle")}</h2>
      <p className="mt-1 text-xs text-slate-500">{t("cfHint")}</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="text-sm text-slate-700">
          {t("cfFixtureId")}
          <input
            className={`${input} w-36`}
            inputMode="numeric"
            value={uid}
            placeholder="35371"
            onChange={(e) => {
              setUid(e.target.value);
              setPreview(null);
            }}
          />
        </label>
        <button type="button" className={btn} disabled={!uidValid || busy !== null} onClick={() => call("preview")}>
          {busy === "preview" ? <Loader2 size={16} className="animate-spin" /> : <CloudDownload size={16} />}
          {t("cfPreview")}
        </button>
      </div>

      {busy === "preview" && (
        <p className="mt-3 flex items-center gap-2 text-sm text-slate-600" role="status">
          <Loader2 size={14} className="animate-spin" />
          {t("cfLoading")}
        </p>
      )}
      {error && <p role="alert" className="mt-3 whitespace-pre-wrap text-sm text-red-600">{error}</p>}
      {note && <p className="mt-3 text-sm text-green-700">{note}</p>}
      {preview && (
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
          <p className="font-medium text-slate-900">
            {preview.fixture.homeTeam} {preview.fixture.homeScore ?? "-"} : {preview.fixture.awayScore ?? "-"}{" "}
            {preview.fixture.awayTeam}
          </p>
          <p className="text-xs text-slate-500">
            {preview.fixture.competitionName}
            {preview.fixture.round ? ` / ${preview.fixture.round}` : ""} / {preview.fixture.date}
          </p>
          <p className="mt-2">{t("cfEvents", { count: preview.events })}</p>
          <p className="text-xs text-slate-500">
            {t("cfSession", { id: preview.session.id, count: preview.session.sessionCount })}
          </p>
          <p className="text-xs text-slate-500">{t("cfTiming", { seconds: preview.window_lead_seconds })}</p>
          <p className="text-xs text-slate-500">
            {t("cfPeriods", {
              list: preview.periods.map((p) => `${p.period}: ${p.events} (+${p.offset}s)`).join(", "),
            })}
          </p>
          {preview.skipped_unknown_team > 0 && (
            <p className="text-xs text-amber-700">{t("cfSkipped", { count: preview.skipped_unknown_team })}</p>
          )}
          <p className="mt-2 text-xs text-slate-600">
            {preview.stats.map((s) => `${s.name} ${s.count}`).join(", ")}
          </p>
          {preview.will_replace && (
            <label className="mt-3 flex items-start gap-2 text-amber-800">
              <input type="checkbox" className="mt-1" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
              <span>{t("cfReplace", { file: preview.current_file ?? "" })}</span>
            </label>
          )}
          <button type="button" className={`${btn} mt-3`} disabled={!canSave || busy !== null} onClick={() => call("save")}>
            {busy === "save" ? <Loader2 size={16} className="animate-spin" /> : null}
            {hasMaster ? t("cfSaveReplace") : t("cfSave")}
          </button>
        </div>
      )}
      <details className="mt-4 rounded-xl border border-slate-200 p-3">
        <summary className="cursor-pointer text-sm font-medium text-slate-700">{t("cfFind")}</summary>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-sm text-slate-700">
            {t("cfFrom")}
            <input type="date" className={input} value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="text-sm text-slate-700">
            {t("cfLastDay")}
            <input type="date" className={input} value={lastDay} onChange={(e) => setLastDay(e.target.value)} />
          </label>
          <label className="text-sm text-slate-700">
            {t("cfSport")}
            <select className={input} value={sport} onChange={(e) => setSport(e.target.value)}>
              <option value="">{t("cfAllSports")}</option>
              <option value="Soccer">Soccer</option>
              <option value="Australian Rules Football">Australian Rules Football</option>
            </select>
          </label>
          <button type="button" className={btn} disabled={finding} onClick={find}>
            {finding ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
            {t("cfSearch")}
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-500">{t("cfRangeHint")}</p>
        {fixtures && (
          <div className="mt-3">
            <input
              className={`${input} w-72 max-w-full`}
              value={search}
              placeholder={t("cfFilter")}
              onChange={(e) => setSearch(e.target.value)}
            />
            {shown.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">{t("cfNone")}</p>
            ) : (
              <ul className="mt-2 max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 text-sm">
                {shown.map((f) => (
                  <li key={f.uid}>
                    <button
                      type="button"
                      disabled={busy !== null}
                      className={`flex w-full flex-wrap items-center gap-x-3 px-3 py-2 text-left hover:bg-slate-50 disabled:opacity-50 ${
                        uid === String(f.uid) ? "bg-slate-100" : ""
                      }`}
                      onClick={() => pick(f)}
                    >
                      <span className="font-mono text-slate-900">{f.uid}</span>
                      <span className="text-slate-500">{f.date}</span>
                      <span className="text-slate-800">
                        {f.homeTeam} {f.homeScore ?? "-"} : {f.awayScore ?? "-"} {f.awayTeam}
                      </span>
                      <span className="text-xs text-slate-400">
                        {f.competitionName}
                        {f.round ? ` / ${f.round}` : ""} / {f.eventCount}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </details>

    </div>
  );
}
