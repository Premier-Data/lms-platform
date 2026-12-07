"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { CloudDownload, Loader2, Play, Upload, X } from "lucide-react";
import type { MasterCheck, MasterPath } from "@/lib/accuracy/master-grading";
import { matchFilesToLearners, runQueue, selectVisibleFilled, type Unmatched } from "@/lib/accuracy/grade-all";

const CONCURRENCY = 3;

type RowState =
  | { s: "queued" }
  | { s: "grading" }
  | { s: "done"; score: string }
  | { s: "error"; message: string };

type Pending = Unmatched<File> & { id: number };

type ToolMatch = {
  input: string;
  codingUserId: string | null;
  userName: string | null;
  sessionId: string | null;
  learnerId: string | null;
  matchKind: "id" | "name" | "none" | "ambiguous";
  error?: string;
};

const SESSION_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOOL_USER_RE = /^[A-Za-z0-9._-]{1,100}$/;

const inputCls =
  "rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-pd-red focus:outline-none";
const pct = (f: number) => `${(f * 100).toFixed(1)}%`;
const slotKey = (stepId: string, userId: string) => `${stepId}:${userId}`;
const KIND_KEY = {
  specific_stats: "mgKindSpecific",
  golden_accuracy: "mgKindGolden",
  practice: "mgKindPractice",
} as const;

export function AccuracyMasterGrade({
  paths,
  initialPathId,
  initialUserId,
}: {
  paths: MasterPath[];
  initialPathId?: string;
  initialUserId?: string;
}) {
  const t = useTranslations("accuracyBuilder");
  const router = useRouter();
  const [pathId, setPathId] = useState(
    initialPathId && paths.some((p) => p.id === initialPathId) ? initialPathId : ""
  );
  const [sport, setSport] = useState("");
  const [round, setRound] = useState("");
  const [kind, setKind] = useState("");
  const [onlyUngraded, setOnlyUngraded] = useState(false);
  const [tolerance, setTolerance] = useState("3");
  const [files, setFiles] = useState<Record<string, File>>({});
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [pending, setPending] = useState<Record<string, Pending[]>>({});
  const [matchedNote, setMatchedNote] = useState<Record<string, number>>({});
  const [running, setRunning] = useState(false);
  const [summary, setSummary] = useState("");
  const [notice, setNotice] = useState("");
  const pendingId = useRef(0);
  // Coding tool ids saved during this visit, on top of the ones the page loaded.
  const [toolIds, setToolIds] = useState<Record<string, string | null>>({});
  // Per check: learners the tool grade could not run for because they have no coding tool id.
  const [toolMissing, setToolMissing] = useState<Record<string, string[]>>({});
  const [toolInput, setToolInput] = useState<Record<string, string>>({});
  const [toolMatches, setToolMatches] = useState<Record<string, ToolMatch[]>>({});

  const codingIdOf = (l: { id: string; codingUserId?: string | null }) =>
    l.id in toolIds ? toolIds[l.id] : (l.codingUserId ?? null);

  const allChecks = useMemo(() => paths.flatMap((p) => p.checks), [paths]);
  const sports = useMemo(
    () => [...new Set(allChecks.map((c) => c.sportName).filter(Boolean))].sort() as string[],
    [allChecks]
  );
  const rounds = useMemo(
    () => [...new Set(allChecks.map((c) => c.roundName).filter(Boolean))].sort() as string[],
    [allChecks]
  );
  const kinds = useMemo(() => [...new Set(allChecks.map((c) => c.kind))], [allChecks]);

  const visible = useMemo(
    () =>
      paths
        .filter((p) => !pathId || p.id === pathId)
        .map((p) => ({
          ...p,
          checks: p.checks
            .filter((c) => (!sport || c.sportName === sport) && (!round || c.roundName === round))
            .filter((c) => !kind || c.kind === kind)
            .map((c) => ({
              ...c,
              learners: onlyUngraded
                ? c.learners.filter((l) => !l.graded || rows[slotKey(c.stepId, l.id)] || files[slotKey(c.stepId, l.id)])
                : c.learners,
            }))
            .filter((c) => !onlyUngraded || c.learners.length > 0),
        }))
        .filter((p) => p.checks.length > 0),
    [paths, pathId, sport, round, kind, onlyUngraded, rows, files]
  );

  const { toGrade, hidden } = useMemo(() => {
    const visibleKeys = new Set(
      visible.flatMap((p) => p.checks.flatMap((c) => c.learners.map((l) => slotKey(c.stepId, l.id))))
    );
    const filledKeys = Object.keys(files).filter((k) => {
      const st = rows[k]?.s;
      return st !== "queued" && st !== "grading";
    });
    return selectVisibleFilled(filledKeys, visibleKeys);
  }, [visible, files, rows]);

  function setFile(check: MasterCheck, userId: string, file: File | undefined) {
    const k = slotKey(check.stepId, userId);
    setSummary("");
    setFiles((f) => {
      const n = { ...f };
      if (file) n[k] = file;
      else delete n[k];
      return n;
    });
    setRows((r) => {
      const n = { ...r };
      delete n[k];
      return n;
    });
  }

  function dropOnRow(check: MasterCheck, userId: string, list: FileList | null) {
    if (!check.hasMaster || running || !list?.[0]) return;
    setFile(check, userId, list[0]);
  }

  function dropOnCheck(check: MasterCheck, list: FileList | null) {
    if (!check.hasMaster || running || !list || list.length === 0) return;
    const dropped = [...list];
    const { matched, unmatched } = matchFilesToLearners(dropped, check.learners);
    setSummary("");
    setFiles((f) => {
      const n = { ...f };
      for (const m of matched) n[slotKey(check.stepId, m.learnerId)] = m.file;
      return n;
    });
    setRows((r) => {
      const n = { ...r };
      for (const m of matched) delete n[slotKey(check.stepId, m.learnerId)];
      return n;
    });
    setMatchedNote((n) => ({ ...n, [check.stepId]: matched.length }));
    setPending((p) => ({
      ...p,
      [check.stepId]: [...(p[check.stepId] ?? []), ...unmatched.map((u) => ({ ...u, id: ++pendingId.current }))],
    }));
  }

  function assignPending(check: MasterCheck, id: number, userId: string) {
    const item = pending[check.stepId]?.find((x) => x.id === id);
    if (!item || !userId) return;
    setFile(check, userId, item.file);
    discardPending(check.stepId, id);
  }

  function discardPending(stepId: string, id: number) {
    setPending((p) => ({ ...p, [stepId]: (p[stepId] ?? []).filter((x) => x.id !== id) }));
  }

  async function gradeAll() {
    const keys = toGrade;
    if (keys.length === 0) {
      setNotice(t("mgNothingToGrade"));
      return;
    }
    await runGrades(keys, (k) => {
      const form = new FormData();
      form.set("file", files[k]);
      return form;
    });
  }

  // Grades every learner of the check that has a coding tool id; the others are listed for manual entry.
  async function toolGradeCheck(check: MasterCheck) {
    const learners = check.learners.filter((l) => !(onlyUngraded && l.graded));
    const withId = learners.filter((l) => codingIdOf(l));
    const missing = learners.filter((l) => !codingIdOf(l)).map((l) => l.id);
    setToolMissing((m) => ({ ...m, [check.stepId]: missing }));
    if (withId.length === 0) {
      setNotice(t("mgToolNothing"));
      return;
    }
    await runGrades(
      withId.map((l) => slotKey(check.stepId, l.id)),
      () => {
        const form = new FormData();
        form.set("source", "tool");
        return form;
      }
    );
  }

  async function toolGradeOne(check: MasterCheck, userId: string) {
    const k = slotKey(check.stepId, userId);
    const value = (toolInput[k] ?? "").trim();
    const isSession = SESSION_RE.test(value);
    if (!isSession && !TOOL_USER_RE.test(value)) {
      setRows((r) => ({ ...r, [k]: { s: "error", message: t("mgToolInvalid") } }));
      return;
    }
    const result = await runGrades([k], () => {
      const form = new FormData();
      form.set("source", "tool");
      form.set(isSession ? "session_id" : "coding_user_id", value);
      return form;
    });
    if (result.ok === 1) {
      // The grade route stores a typed coding tool id for the learner.
      if (!isSession) setToolIds((m) => ({ ...m, [userId]: value }));
      setToolMissing((m) => ({ ...m, [check.stepId]: (m[check.stepId] ?? []).filter((id) => id !== userId) }));
    }
  }

  async function lookupToolIds(check: MasterCheck, text: string) {
    const ids = [...new Set(text.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean))].slice(0, 50);
    if (ids.length === 0) return;
    setNotice("");
    const res = await fetch("/api/admin/accuracy/coding-sessions/match", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ step_id: check.stepId, coding_user_ids: ids }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setNotice((data.error as string) ?? t("mgToolLookupFailed"));
      return;
    }
    setToolMatches((m) => ({ ...m, [check.stepId]: (data.results as ToolMatch[]) ?? [] }));
  }

  function useToolMatch(check: MasterCheck, userId: string, value: string) {
    setToolInput((m) => ({ ...m, [slotKey(check.stepId, userId)]: value }));
  }

  async function runGrades(keys: string[], formFor: (k: string) => FormData) {
    setNotice("");
    setSummary("");
    setRunning(true);
    setRows((r) => {
      const n = { ...r };
      for (const k of keys) n[k] = { s: "queued" };
      return n;
    });
    const result = await runQueue(keys, CONCURRENCY, async (k) => {
      const [stepId, userId] = k.split(":");
      setRows((r) => ({ ...r, [k]: { s: "grading" } }));
      try {
        const form = formFor(k);
        form.set("step_id", stepId);
        form.set("user_id", userId);
        form.set("tolerance", tolerance);
        const res = await fetch("/api/admin/accuracy/grade", { method: "POST", body: form });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error((data.error as string) ?? `HTTP ${res.status}`);
        setRows((r) => ({ ...r, [k]: { s: "done", score: pct(data.result.accuracy as number) } }));
        setFiles((f) => {
          const n = { ...f };
          delete n[k];
          return n;
        });
      } catch (e) {
        setRows((r) => ({
          ...r,
          [k]: { s: "error", message: e instanceof Error ? e.message : "Grading failed" },
        }));
        throw e;
      }
    });
    setRunning(false);
    setSummary(t("mgSummary", { ok: result.ok, failed: result.failed }));
    router.refresh();
    return result;
  }

  const selectCls = `${inputCls} mt-1 w-full`;
  const label = "text-sm font-medium text-slate-700";

  return (
    <div className="space-y-6">
      <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 md:grid-cols-5">
        <label className={label}>
          {t("mgFilterPath")}
          <select className={selectCls} value={pathId} onChange={(e) => setPathId(e.target.value)}>
            <option value="">{t("mgAll")}</option>
            {paths.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          {t("mgFilterSport")}
          <select className={selectCls} value={sport} onChange={(e) => setSport(e.target.value)}>
            <option value="">{t("mgAll")}</option>
            {sports.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          {t("mgFilterRound")}
          <select className={selectCls} value={round} onChange={(e) => setRound(e.target.value)}>
            <option value="">{t("mgAll")}</option>
            {rounds.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          {t("mgFilterKind")}
          <select className={selectCls} value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">{t("mgAll")}</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {t(KIND_KEY[k])}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          {t("mgTolerance")}
          <input
            className={selectCls}
            type="number"
            min={0}
            max={60}
            step="0.5"
            value={tolerance}
            onChange={(e) => setTolerance(e.target.value)}
          />
        </label>
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700 md:col-span-5">
          <input type="checkbox" checked={onlyUngraded} onChange={(e) => setOnlyUngraded(e.target.checked)} />
          {t("mgOnlyUngraded")}
        </label>
      </div>

      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white/95 px-5 py-3 backdrop-blur">
        <button
          type="button"
          onClick={gradeAll}
          disabled={running || toGrade.length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg bg-pd-red px-4 py-2 text-sm font-semibold text-white transition hover:bg-pd-red-hover disabled:opacity-50"
        >
          {running ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
          {running
            ? t("mgGrading_all", {
                count: Object.values(rows).filter((r) => r.s === "queued" || r.s === "grading").length,
              })
            : t("mgGradeAll", { count: toGrade.length })}
        </button>
        {hidden.length > 0 && <span className="text-sm text-slate-600">{t("mgHiddenNote", { count: hidden.length })}</span>}
        {notice && <span className="text-sm text-amber-700">{notice}</span>}
        {summary && <span className="text-sm text-slate-700">{summary}</span>}
      </div>

      {visible.length === 0 && (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-400">
          {t("mgNoMatch")}
        </p>
      )}

      {visible.map((p) => (
        <section key={p.id} className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-900">{p.title}</h2>
          {p.checks.map((c) => (
            <CheckCard
              key={c.stepId}
              check={c}
              files={files}
              rows={rows}
              pending={pending[c.stepId] ?? []}
              matched={matchedNote[c.stepId]}
              highlightUser={p.id === initialPathId ? initialUserId : undefined}
              disabled={running}
              onFile={setFile}
              onDropRow={dropOnRow}
              onDropCheck={dropOnCheck}
              onAssign={assignPending}
              onDiscard={discardPending}
              tool={{
                codingIdOf,
                missing: toolMissing[c.stepId] ?? [],
                input: toolInput,
                matches: toolMatches[c.stepId] ?? [],
                onGradeAll: toolGradeCheck,
                onGradeOne: toolGradeOne,
                onInput: (k, v) => setToolInput((m) => ({ ...m, [k]: v })),
                onLookup: lookupToolIds,
                onUse: useToolMatch,
              }}
            />
          ))}
        </section>
      ))}
    </div>
  );
}

function CheckCard({
  check,
  files,
  rows,
  pending,
  matched,
  highlightUser,
  disabled,
  onFile,
  onDropRow,
  onDropCheck,
  onAssign,
  onDiscard,
  tool,
}: {
  check: MasterCheck;
  files: Record<string, File>;
  rows: Record<string, RowState>;
  pending: Pending[];
  matched: number | undefined;
  highlightUser: string | undefined;
  disabled: boolean;
  onFile: (c: MasterCheck, userId: string, f: File | undefined) => void;
  onDropRow: (c: MasterCheck, userId: string, l: FileList | null) => void;
  onDropCheck: (c: MasterCheck, l: FileList | null) => void;
  onAssign: (c: MasterCheck, id: number, userId: string) => void;
  onDiscard: (stepId: string, id: number) => void;
  tool: {
    codingIdOf: (l: { id: string; codingUserId?: string | null }) => string | null;
    missing: string[];
    input: Record<string, string>;
    matches: ToolMatch[];
    onGradeAll: (c: MasterCheck) => void;
    onGradeOne: (c: MasterCheck, userId: string) => void;
    onInput: (key: string, value: string) => void;
    onLookup: (c: MasterCheck, text: string) => void;
    onUse: (c: MasterCheck, userId: string, value: string) => void;
  };
}) {
  const t = useTranslations("accuracyBuilder");
  const locale = useLocale();
  const [over, setOver] = useState(false);
  const [lookupText, setLookupText] = useState("");
  const matchLabel = {
    id: t("mgToolMatchId"),
    name: t("mgToolMatchName"),
    none: t("mgToolMatchNone"),
    ambiguous: t("mgToolMatchAmbiguous"),
  } as const;
  const missingLearners = check.learners.filter((l) => tool.missing.includes(l.id));
  const locked = !check.hasMaster || disabled;
  const reason = {
    none: t("mgReasonNone"),
    ambiguous: t("mgReasonAmbiguous"),
    duplicate: t("mgReasonDuplicate"),
  } as const;
  const meta = [check.sportName, check.roundName, check.categoryName].filter(Boolean).join(" / ");

  return (
    <div className="rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-100 px-5 py-3">
        <h3 className="font-semibold text-slate-900">{check.title}</h3>
        {meta && <span className="text-sm text-slate-500">{meta}</span>}
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
          {t(KIND_KEY[check.kind])}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-xs ${
            check.hasMaster ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-800"
          }`}
        >
          {check.hasMaster ? t("mgHasMaster") : t("mgNoMaster")}
        </span>
        {check.hasMaster && check.learners.length > 0 && (
          <button
            type="button"
            onClick={() => tool.onGradeAll(check)}
            disabled={locked}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <CloudDownload size={14} />
            {t("mgToolGradeAll")}
          </button>
        )}
      </div>

      {!check.hasMaster && <p className="px-5 pt-3 text-sm text-amber-700">{t("mgNoMasterNote")}</p>}

      {check.hasMaster && check.learners.length > 0 && (
        <div
          onDragOver={(e) => {
            if (locked) return;
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            onDropCheck(check, e.dataTransfer.files);
          }}
          className={`mx-5 mt-3 rounded-lg border border-dashed px-3 py-2 text-center text-xs ${
            over ? "border-pd-red bg-red-50 text-pd-red" : "border-slate-300 text-slate-500"
          }`}
        >
          {t("mgDropMany")}
          {matched !== undefined && matched > 0 && (
            <span className="ml-2 text-green-700">{t("mgMatchedCount", { count: matched })}</span>
          )}
        </div>
      )}

      {pending.length > 0 && (
        <div className="mx-5 mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="text-sm font-medium text-amber-900">{t("mgUnmatchedTitle")}</p>
          <ul className="mt-2 space-y-2">
            {pending.map((u) => {
              const options = u.candidateIds.length
                ? check.learners.filter((l) => u.candidateIds.includes(l.id))
                : check.learners;
              return (
                <li key={u.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium text-slate-800">{u.file.name}</span>
                  <span className="text-xs text-slate-600">{reason[u.reason]}</span>
                  <select
                    className={`${inputCls} py-1`}
                    defaultValue=""
                    aria-label={t("mgAssignTo")}
                    onChange={(e) => onAssign(check, u.id, e.target.value)}
                  >
                    <option value="">{t("mgAssignTo")}</option>
                    {options.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => onDiscard(check.stepId, u.id)}
                    className="text-xs text-slate-500 underline hover:text-slate-800"
                  >
                    {t("mgDiscard")}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {missingLearners.length > 0 && (
        <div className="mx-5 mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="text-sm font-medium text-amber-900">{t("mgToolMissingTitle")}</p>
          <p className="mt-1 text-xs text-amber-800">{t("mgToolMissingHint")}</p>
          <ul className="mt-2 space-y-2">
            {missingLearners.map((l) => {
              const k = slotKey(check.stepId, l.id);
              return (
                <li key={l.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="min-w-40 font-medium text-slate-800">{l.name}</span>
                  <input
                    className={`${inputCls} w-72 py-1`}
                    value={tool.input[k] ?? ""}
                    placeholder={t("mgToolIdPlaceholder")}
                    aria-label={t("mgToolIdPlaceholder")}
                    onChange={(e) => tool.onInput(k, e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => tool.onGradeOne(check, l.id)}
                    disabled={locked || !(tool.input[k] ?? "").trim()}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50"
                  >
                    {t("mgToolGradeOne")}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 border-t border-amber-200 pt-3">
            <label className="text-xs font-medium text-amber-900" htmlFor={`lookup-${check.stepId}`}>
              {t("mgToolLookupLabel")}
            </label>
            <div className="mt-1 flex flex-wrap items-start gap-2">
              <textarea
                id={`lookup-${check.stepId}`}
                className={`${inputCls} h-16 w-72 py-1`}
                value={lookupText}
                onChange={(e) => setLookupText(e.target.value)}
              />
              <button
                type="button"
                onClick={() => tool.onLookup(check, lookupText)}
                disabled={locked || !lookupText.trim()}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50"
              >
                {t("mgToolLookup")}
              </button>
            </div>
            {tool.matches.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs">
                {tool.matches.map((m) => {
                  const target = m.learnerId ? missingLearners.find((l) => l.id === m.learnerId) : undefined;
                  return (
                    <li key={m.input} className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-slate-800">{m.userName ?? m.codingUserId ?? m.input}</span>
                      <span className="text-slate-500">{m.input}</span>
                      <span className="text-slate-600">
                        {m.error ?? (m.sessionId ? matchLabel[m.matchKind] : t("mgToolNoSession"))}
                      </span>
                      {target && m.sessionId && (
                        <button
                          type="button"
                          onClick={() => tool.onUse(check, target.id, m.codingUserId ?? m.input)}
                          className="text-pd-red underline"
                        >
                          {t("mgToolUse", { name: target.name })}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {check.learners.length === 0 ? (
        <p className="px-5 py-4 text-sm text-slate-400">{t("mgNoLearners")}</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
          {check.learners.map((l) => {
            const k = slotKey(check.stepId, l.id);
            const file = files[k];
            const st = rows[k];
            return (
              <li
                key={l.id}
                onDragOver={(e) => {
                  if (!locked) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onDropRow(check, l.id, e.dataTransfer.files);
                }}
                className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2 text-sm ${
                  highlightUser === l.id ? "bg-yellow-50" : ""
                }`}
              >
                <div className="min-w-48 flex-1">
                  <p className="font-medium text-slate-900">{l.name}</p>
                  {l.email && l.email !== l.name && <p className="text-xs text-slate-500">{l.email}</p>}
                  {tool.codingIdOf(l) && (
                    <p className="text-xs text-slate-400">{t("mgToolCodingId", { id: tool.codingIdOf(l) as string })}</p>
                  )}
                </div>
                <div className="min-w-40 text-slate-600">
                  {l.graded && l.accuracy !== null && l.gradedAt ? (
                    <span>
                      {t("mgGradedOn", {
                        score: pct(l.accuracy),
                        date: new Date(l.gradedAt).toLocaleDateString(locale === "vi" ? "vi-VN" : "en-AU"),
                      })}
                    </span>
                  ) : (
                    <span className="text-slate-400">{t("mgNotGraded")}</span>
                  )}
                  {l.checkNos.length > 0 && (
                    <span className="ml-2 inline-flex flex-wrap gap-x-2">
                      {l.checkNos.map((n) => (
                        <Link
                          key={n}
                          href={`/accuracy/compare?check=${n}`}
                          className="text-xs font-medium text-pd-red hover:underline"
                          title={t("mgOpenComparison")}
                        >
                          {t("mgOpenComparisonShort", { number: n })}
                        </Link>
                      ))}
                    </span>
                  )}
                </div>
                <div className="flex min-w-56 items-center gap-2">
                  {file ? (
                    <>
                      <span className="max-w-48 truncate text-slate-700" title={file.name}>
                        {file.name}
                      </span>
                      {!locked && (
                        <button
                          type="button"
                          onClick={() => onFile(check, l.id, undefined)}
                          className="text-slate-400 hover:text-red-600"
                          aria-label={t("mgRemoveFile")}
                        >
                          <X size={14} />
                        </button>
                      )}
                    </>
                  ) : (
                    <label
                      className={`inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 text-xs ${
                        locked ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:bg-slate-50"
                      }`}
                    >
                      <Upload size={12} />
                      {t("mgChooseFile")}
                      <input
                        type="file"
                        accept=".json,application/json"
                        className="sr-only"
                        disabled={locked}
                        onChange={(e) => {
                          onFile(check, l.id, e.target.files?.[0]);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  )}
                  {!file && !locked && <span className="text-xs text-slate-400">{t("mgDropHere")}</span>}
                </div>
                <div className="min-w-32 text-xs" aria-live="polite">
                  {st?.s === "queued" && <span className="text-slate-500">{t("mgQueued")}</span>}
                  {st?.s === "grading" && (
                    <span className="inline-flex items-center gap-1 text-slate-700">
                      <Loader2 size={12} className="animate-spin" />
                      {t("mgGrading")}
                    </span>
                  )}
                  {st?.s === "done" && (
                    <span className="font-medium text-green-700">{t("mgDone", { score: st.score })}</span>
                  )}
                  {st?.s === "error" && (
                    <span className="text-red-600">{t("mgError", { message: st.message })}</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
