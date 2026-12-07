"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Loader2, Play, Trash2 } from "lucide-react";

type Step = { id: string; path_id: string; label: string; kindLabel: string; hasMaster: boolean };
type Learner = { id: string; name: string; email: string; codingUserId?: string | null };
type Preview = {
  sessions: { id: string; name: string | null; eventCount: number; updatedAt: string; official: boolean }[];
  picked: { id: string; reason: "official" | "latest" } | null;
};
const SESSION_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type GradePath = { id: string; title: string; steps: Step[]; learners: Learner[] };

type Category = { category: string; total: number; exact: number; accuracy: number };
type Result = {
  id: string;
  created_at: string;
  learner_file_name: string | null;
  tolerance: number;
  accuracy: number;
  master_total: number;
  analyst_total: number;
  exact: number;
  wrong_stat: number;
  wrong_player: number;
  wrong_team: number;
  missed: number;
  extra: number;
  avg_time_drift: number | null;
  category_breakdown: Category[] | Record<string, never>;
  stats_compared: string[];
};

const inputCls =
  "rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-pd-red focus:outline-none";
const pct = (f: number) => `${(f * 100).toFixed(1)}%`;

export function AccuracyGradeForm({
  paths,
  initialPathId,
  initialUserId,
}: {
  paths: GradePath[];
  initialPathId?: string;
  initialUserId?: string;
}) {
  const t = useTranslations("accuracySteps");
  const [pathId, setPathId] = useState(initialPathId ?? paths[0]?.id ?? "");
  const path = useMemo(() => paths.find((p) => p.id === pathId), [paths, pathId]);
  const [userId, setUserId] = useState(initialUserId ?? "");
  const [stepId, setStepId] = useState("");
  const [tolerance, setTolerance] = useState("3");
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState<"file" | "tool">("file");
  // Coding tool ids saved during this visit, on top of the ones the page loaded.
  const [savedIds, setSavedIds] = useState<Record<string, string | null>>({});
  const [codingId, setCodingId] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [idNote, setIdNote] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [latest, setLatest] = useState<Result | null>(null);
  const [attempts, setAttempts] = useState<Result[]>([]);

  async function loadAttempts() {
    if (!stepId || !userId) {
      setAttempts([]);
      return;
    }
    const res = await fetch(`/api/admin/accuracy/results?step_id=${stepId}&user_id=${userId}`);
    const data = await res.json().catch(() => ({}));
    setAttempts(res.ok ? (data.results as Result[]) : []);
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAttempts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepId, userId]);

  const learner = path?.learners.find((l) => l.id === userId);
  const storedId = userId in savedIds ? savedIds[userId] : (learner?.codingUserId ?? null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCodingId(storedId ?? "");
    setSessionId("");
    setPreview(null);
    setIdNote("");
    // Reset only when another learner or step is chosen, not after saving the id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, stepId]);

  async function saveId() {
    setIdNote("");
    setError("");
    const res = await fetch("/api/admin/accuracy/coder-ids", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: userId, coding_tool_user_id: codingId.trim() || null }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError((data.error as string) ?? t("ctSaveFailed"));
      return;
    }
    setSavedIds((m) => ({ ...m, [userId]: codingId.trim() || null }));
    setIdNote(t("ctIdSaved"));
  }

  async function checkSession() {
    if (!stepId || !userId) {
      setError(t("ctChooseLearnerStep"));
      return;
    }
    setPreviewBusy(true);
    setError("");
    setPreview(null);
    const q = new URLSearchParams({ step_id: stepId, user_id: userId });
    if (codingId.trim()) q.set("coding_user_id", codingId.trim());
    const res = await fetch(`/api/admin/accuracy/coding-sessions?${q.toString()}`);
    const data = await res.json().catch(() => ({}));
    setPreviewBusy(false);
    if (!res.ok) {
      setError((data.error as string) ?? t("ctPreviewFailed"));
      return;
    }
    setPreview(data as Preview);
  }

  async function runTool() {
    if (!stepId || !userId) {
      setError(t("ctChooseLearnerStep"));
      return;
    }
    if (!codingId.trim() && !sessionId.trim()) {
      setError(t("ctNeedId"));
      return;
    }
    if (sessionId.trim() && !SESSION_RE.test(sessionId.trim())) {
      setError(t("ctBadSession"));
      return;
    }
    setBusy(true);
    setError("");
    setLatest(null);
    const form = new FormData();
    form.set("step_id", stepId);
    form.set("user_id", userId);
    form.set("tolerance", tolerance);
    form.set("source", "tool");
    if (codingId.trim()) form.set("coding_user_id", codingId.trim());
    if (sessionId.trim()) form.set("session_id", sessionId.trim());
    const res = await fetch("/api/admin/accuracy/grade", { method: "POST", body: form });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      // Shown verbatim: it lists any stat combination the converter does not know.
      setError((data.error as string) ?? "Grading failed");
      return;
    }
    if (codingId.trim()) setSavedIds((m) => ({ ...m, [userId]: codingId.trim() }));
    setLatest(data.result as Result);
    void loadAttempts();
  }

  async function run() {
    if (source === "tool") return runTool();
    if (!stepId || !userId || !file) {
      setError("Choose a learner, a step and a learner JSON file.");
      return;
    }
    setBusy(true);
    setError("");
    setLatest(null);
    const form = new FormData();
    form.set("step_id", stepId);
    form.set("user_id", userId);
    form.set("tolerance", tolerance);
    form.set("file", file);
    const res = await fetch("/api/admin/accuracy/grade", { method: "POST", body: form });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError((data.error as string) ?? "Grading failed");
      return;
    }
    setLatest(data.result as Result);
    setFile(null);
    void loadAttempts();
  }

  async function remove(id: string) {
    const countRes = await fetch(`/api/admin/accuracy/results?disputes_for=${id}`);
    const countData = await countRes.json().catch(() => ({}));
    if (!countRes.ok) {
      setError((countData.error as string) ?? t("deleteFailed"));
      return;
    }
    const disputes = Number(countData.disputes) || 0;
    const message = disputes > 0 ? t("deleteAttemptWithDisputes", { count: disputes }) : t("deleteAttempt");
    if (!confirm(message)) return;
    const res = await fetch(`/api/admin/accuracy/results?id=${id}`, { method: "DELETE" });
    if (res.ok) {
      if (latest?.id === id) setLatest(null);
      void loadAttempts();
    } else {
      const data = await res.json().catch(() => ({}));
      setError((data.error as string) ?? t("deleteFailed"));
    }
  }

  const step = path?.steps.find((s) => s.id === stepId);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 md:grid-cols-2">
        <label className="text-sm font-medium text-slate-700">
          Learning path
          <select
            className={`${inputCls} mt-1 w-full`}
            value={pathId}
            onChange={(e) => {
              setPathId(e.target.value);
              setUserId("");
              setStepId("");
            }}
          >
            {paths.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">
          Learner
          <select
            className={`${inputCls} mt-1 w-full`}
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
          >
            <option value="">Select a learner</option>
            {(path?.learners ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
                {l.email && l.email !== l.name ? ` (${l.email})` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">
          Step
          <select
            className={`${inputCls} mt-1 w-full`}
            value={stepId}
            onChange={(e) => setStepId(e.target.value)}
          >
            <option value="">Select a step</option>
            {(path?.steps ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.kindLabel}: {s.label}
                {s.hasMaster ? "" : " (no master JSON)"}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">
          Tolerance (seconds)
          <input
            className={`${inputCls} mt-1 w-full`}
            type="number"
            min={0}
            max={60}
            step="0.5"
            value={tolerance}
            onChange={(e) => setTolerance(e.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-4 text-sm font-medium text-slate-700 md:col-span-2">
          <label className="inline-flex items-center gap-2">
            <input type="radio" checked={source === "file"} onChange={() => setSource("file")} />
            {t("ctSourceFile")}
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="radio" checked={source === "tool"} onChange={() => setSource("tool")} />
            {t("ctSourceTool")}
          </label>
        </div>
        {source === "file" ? (
          <label className="text-sm font-medium text-slate-700 md:col-span-2">
            Learner JSON
            <input
              className="mt-1 block w-full text-sm"
              type="file"
              accept=".json,application/json"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </label>
        ) : (
          <div className="grid gap-4 md:col-span-2 md:grid-cols-2">
            <div className="text-sm font-medium text-slate-700">
              <label htmlFor="ct-coding-id">{t("ctCodingId")}</label>
              <div className="mt-1 flex gap-2">
                <input
                  id="ct-coding-id"
                  className={`${inputCls} w-full`}
                  value={codingId}
                  disabled={!userId}
                  onChange={(e) => {
                    setCodingId(e.target.value);
                    setIdNote("");
                  }}
                />
                <button
                  type="button"
                  onClick={saveId}
                  disabled={!userId || codingId.trim() === (storedId ?? "")}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50 disabled:opacity-50"
                >
                  {t("ctSaveId")}
                </button>
              </div>
              <p className="mt-1 text-xs font-normal text-slate-500">{idNote || t("ctCodingIdHint")}</p>
            </div>
            <label className="text-sm font-medium text-slate-700">
              {t("ctSessionId")}
              <input
                className={`${inputCls} mt-1 w-full`}
                value={sessionId}
                onChange={(e) => setSessionId(e.target.value)}
              />
              <span className="mt-1 block text-xs font-normal text-slate-500">{t("ctSessionIdHint")}</span>
            </label>
            <div className="md:col-span-2">
              <button
                type="button"
                onClick={checkSession}
                disabled={previewBusy || !stepId || !userId}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50 disabled:opacity-50"
              >
                {previewBusy && <Loader2 size={14} className="animate-spin" />}
                {t("ctPreview")}
              </button>
              {preview && <PreviewNote preview={preview} />}
            </div>
          </div>
        )}
        <div className="md:col-span-2">
          <button
            type="button"
            onClick={run}
            disabled={busy || !step?.hasMaster}
            className="inline-flex items-center gap-1.5 rounded-lg bg-pd-red px-4 py-2 text-sm font-semibold text-white transition hover:bg-pd-red-hover disabled:opacity-50"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
            Run comparison
          </button>
          {step && !step.hasMaster && (
            <p className="mt-2 text-sm text-amber-700">
              Upload a master JSON for this item in the <Link href="/admin/accuracy" className="font-medium underline">Accuracy Builder</Link> first.
            </p>
          )}
          {error && <p className="mt-2 whitespace-pre-wrap text-sm text-red-600">{error}</p>}
        </div>
      </div>

      {latest && (
        <div>
          <h2 className="mb-2 text-lg font-semibold text-slate-900">Result</h2>
          <ResultCard r={latest} />
        </div>
      )}

      {stepId && userId && (
        <div>
          <h2 className="mb-2 text-lg font-semibold text-slate-900">Attempts</h2>
          {attempts.length === 0 ? (
            <p className="text-sm text-slate-500">No attempts yet.</p>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-2">When</th>
                    <th className="px-4 py-2">File</th>
                    <th className="px-4 py-2">Accuracy</th>
                    <th className="px-4 py-2">Exact / master</th>
                    <th className="px-4 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {attempts.map((a, i) => (
                    <tr key={a.id}>
                      <td className="px-4 py-2">
                        {new Date(a.created_at).toLocaleString("en-AU")}
                        {i === 0 && (
                          <span className="ml-2 rounded-full bg-green-100 px-2 py-0.5 text-xs text-green-700">
                            current
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-slate-500">{a.learner_file_name}</td>
                      <td className="px-4 py-2 font-semibold">{pct(a.accuracy)}</td>
                      <td className="px-4 py-2">
                        {a.exact} / {a.master_total}
                      </td>
                      <td className="px-4 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => remove(a.id)}
                          className="text-slate-400 hover:text-red-600"
                          aria-label="Delete attempt"
                        >
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PreviewNote({ preview }: { preview: Preview }) {
  const t = useTranslations("accuracySteps");
  const picked = preview.picked ? preview.sessions.find((s) => s.id === preview.picked?.id) : null;
  if (!preview.picked || !picked) return <p className="mt-2 text-sm text-amber-700">{t("ctNoSessions")}</p>;
  return (
    <p className="mt-2 text-sm text-slate-700">
      {t("ctPicked", {
        name: picked.name || picked.id,
        events: picked.eventCount,
        date: new Date(picked.updatedAt).toLocaleString("en-AU"),
        reason: preview.picked.reason === "official" ? t("ctReasonOfficial") : t("ctReasonLatest"),
        count: preview.sessions.length,
      })}
    </p>
  );
}

function ResultCard({ r }: { r: Result }) {
  const cats = Array.isArray(r.category_breakdown) ? r.category_breakdown : [];
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5">
      <p className="text-3xl font-bold text-slate-900">{pct(r.accuracy)}</p>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
        {[
          ["Master events", r.master_total],
          ["Learner events", r.analyst_total],
          ["Exact", r.exact],
          ["Wrong stat", r.wrong_stat],
          ["Wrong player", r.wrong_player],
          ["Wrong team", r.wrong_team],
          ["Missed", r.missed],
          ["Extra", r.extra],
        ].map(([k, v]) => (
          <div key={k as string} className="flex justify-between gap-2">
            <dt className="text-slate-500">{k}</dt>
            <dd className="font-medium tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {r.avg_time_drift !== null && Number.isFinite(r.avg_time_drift) && (
        <p className="mt-2 text-xs text-slate-500">
          Average time drift {r.avg_time_drift.toFixed(2)}s
        </p>
      )}
      {r.stats_compared.length > 0 && (
        <p className="mt-2 text-xs text-slate-500">Stats compared: {r.stats_compared.join(", ")}</p>
      )}
      {cats.length > 0 && (
        <table className="mt-4 w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wider text-slate-500">
            <tr>
              <th className="py-1">Category</th>
              <th className="py-1">Exact / total</th>
              <th className="py-1">Accuracy</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {cats.map((c) => (
              <tr key={c.category}>
                <td className="py-1">{c.category}</td>
                <td className="py-1 tabular-nums">
                  {c.exact} / {c.total}
                </td>
                <td className="py-1 tabular-nums">{pct(c.accuracy)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
