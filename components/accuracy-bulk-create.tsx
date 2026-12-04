"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Layers, Loader2 } from "lucide-react";

type Kind = "specific_stats" | "golden_accuracy" | "practice";
type Sport = { id: string; name: string; templates: { id: string; name: string }[] };
type Round = { id: string; name: string };
type Result = {
  created: { id: string; title: string }[];
  skipped: string[];
  failed: { title: string; error: string }[];
};

const inputCls =
  "w-full rounded-xl border border-slate-300 px-4 py-3 text-slate-900 outline-none focus:border-pd-red";
const labelCls = "mb-1.5 block text-sm font-medium text-slate-700";

export function AccuracyBulkCreate() {
  const t = useTranslations("accuracyBuilder");
  const [sports, setSports] = useState<Sport[]>([]);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [sportId, setSportId] = useState("");
  const [kind, setKind] = useState<Kind>("specific_stats");
  const [roundId, setRoundId] = useState("");
  const [newRound, setNewRound] = useState(false);
  const [roundName, setRoundName] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/accuracy/rounds")
      .then((r) => r.json())
      .then((d) => {
        if (active) setRounds((d.rounds as Round[]) ?? []);
      })
      .catch(() => {});
    fetch("/api/admin/accuracy/sports")
      .then((r) => r.json())
      .then((d) => {
        if (active) setSports((d.sports as Sport[]) ?? []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const specific = kind === "specific_stats";
  const templateCount = sports.find((s) => s.id === sportId)?.templates.length ?? 0;
  const hasRound = newRound ? roundName.trim() !== "" : roundId !== "";
  const ready = sportId !== "" && hasRound && (!specific || templateCount > 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setResult(null);
    const fd = new FormData();
    fd.append("sport_id", sportId);
    fd.append("kind", kind);
    if (newRound) fd.append("round_name", roundName.trim());
    else fd.append("round_id", roundId);
    if (videoUrl.trim()) fd.append("video_url", videoUrl.trim());
    if (file) fd.append("file", file);
    const res = await fetch("/api/admin/accuracy/bulk", { method: "POST", body: fd });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError((data.error as string) ?? "Request failed");
      return;
    }
    const round = data.round as Round | undefined;
    if (round && !rounds.some((r) => r.id === round.id)) {
      setRounds([...rounds, round]);
      setRoundId(round.id);
      setNewRound(false);
    }
    setResult(data as Result);
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <div>
        <label className={labelCls}>{t("bulkVideo")}</label>
        <input
          className={inputCls}
          type="url"
          value={videoUrl}
          onChange={(e) => setVideoUrl(e.target.value)}
          placeholder="https://video.premierdata.com.au/..."
        />
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <label className={labelCls}>{t("bulkSport")}</label>
          <select
            className={inputCls}
            value={sportId}
            onChange={(e) => setSportId(e.target.value)}
            required
          >
            <option value="">{t("selectSport")}</option>
            {sports.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls}>{t("bulkType")}</label>
          <select
            className={inputCls}
            value={kind}
            onChange={(e) => setKind(e.target.value as Kind)}
          >
            <option value="specific_stats">{t("bulkTypeSpecific")}</option>
            <option value="golden_accuracy">{t("bulkTypeGolden")}</option>
            <option value="practice">{t("bulkTypePractice")}</option>
          </select>
        </div>
      </div>
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <label className="text-sm font-medium text-slate-700">{t("bulkRound")}</label>
          <button
            type="button"
            onClick={() => setNewRound(!newRound)}
            className="text-sm font-medium text-pd-red hover:underline"
          >
            {newRound ? t("bulkRoundExisting") : t("bulkRoundNew")}
          </button>
        </div>
        {newRound ? (
          <input
            className={inputCls}
            value={roundName}
            onChange={(e) => setRoundName(e.target.value)}
            placeholder={t("bulkRoundNewName")}
            required
          />
        ) : (
          <select
            className={inputCls}
            value={roundId}
            onChange={(e) => setRoundId(e.target.value)}
            required
          >
            <option value="">{t("itemSelectRound")}</option>
            {rounds.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <div>
        <label className={labelCls}>{t("bulkMaster")}</label>
        <input
          type="file"
          accept=".json,application/json"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="block w-full text-sm text-slate-600"
        />
        <p className="mt-1 text-xs text-slate-500">{t("bulkMasterHint")}</p>
      </div>
      {sportId &&
        (specific ? (
          <p className="text-sm text-slate-500">
            {templateCount > 0 ? t("bulkWillCreate", { count: templateCount }) : t("bulkNoTemplates")}
          </p>
        ) : (
          <p className="text-sm text-slate-500">{t("bulkSingleNote")}</p>
        ))}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={busy || !ready}
        className="inline-flex items-center gap-2 rounded-xl bg-pd-red px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-pd-red-hover disabled:opacity-50"
      >
        {busy ? <Loader2 size={16} className="animate-spin" /> : <Layers size={16} />}
        {busy ? t("bulkCreating") : t("bulkCreateAll")}
      </button>
      {result && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
          <p className="font-medium text-slate-900">
            {t("bulkResult", {
              created: result.created.length,
              skipped: result.skipped.length,
              failed: result.failed.length,
            })}
          </p>
          {result.created.length > 0 && (
            <div>
              <p className="font-medium text-green-700">{t("bulkCreatedList")}</p>
              <ul className="list-disc pl-5 text-slate-700">
                {result.created.map((c) => (
                  <li key={c.id}>{c.title}</li>
                ))}
              </ul>
            </div>
          )}
          {result.skipped.length > 0 && (
            <div>
              <p className="font-medium text-slate-600">{t("bulkSkippedList")}</p>
              <ul className="list-disc pl-5 text-slate-700">
                {result.skipped.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
          )}
          {result.failed.length > 0 && (
            <div>
              <p className="font-medium text-red-700">{t("bulkFailedList")}</p>
              <ul className="list-disc pl-5 text-red-700">
                {result.failed.map((f) => (
                  <li key={f.title}>
                    {f.title}: {f.error}
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-slate-600">{t("bulkFailedRetry")}</p>
            </div>
          )}
        </div>
      )}
    </form>
  );
}
