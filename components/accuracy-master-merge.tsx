"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Loader2, Merge } from "lucide-react";

type MergeType = { code: string; name: string; count: number; inCurrent: boolean; currentCount: number; selected: boolean };
type Timing = {
  pairs: number;
  medianOffset: number | null;
  agreement: number | null;
  mismatch: boolean;
  suggestedOffset: number | null;
};
type Plan = {
  types: MergeType[];
  selected: string[];
  timing: Timing;
  offset: number;
  needsOffset: boolean;
  added: { code: string; name: string; count: number }[];
  skippedDuplicates: number;
  totalBefore: number;
  totalAfter: number;
  current_version: number;
  fixture_mismatch: { master: number; item: number } | null;
};

const btn =
  "inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50";

/** Add the stat types of an old master to the current master: choose types, preview, confirm, save as a new version. */
export function AccuracyMasterMerge({ itemId }: { itemId: string }) {
  const router = useRouter();
  const t = useTranslations("accuracyBuilder");
  const [oldJson, setOldJson] = useState<string | null>(null);
  const [oldName, setOldName] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [offsetText, setOffsetText] = useState("");
  const [busy, setBusy] = useState<"preview" | "save" | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const offset = offsetText.trim() === "" ? undefined : Number(offsetText);
  const offsetValid = offset === undefined || Number.isFinite(offset);

  async function call(mode: "preview" | "save", json: string, selected?: string[], off?: number) {
    setBusy(mode);
    setError("");
    setNote("");
    try {
      const res = await fetch("/api/admin/accuracy/masters/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item_id: itemId,
          mode,
          old_json: json,
          selected,
          offset: off,
          expected_version: mode === "save" ? plan?.current_version : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (mode === "preview") setPlan(null);
        setError(typeof data.error === "string" && data.error ? data.error : t("mmFailed"));
        return;
      }
      if (mode === "preview") {
        setPlan(data as Plan);
        setPicked((data as Plan).selected);
        return;
      }
      setPlan(null);
      setOldJson(null);
      setNote(t("mmSaved", { version: Number(data.version ?? 0) }));
      router.refresh();
    } catch {
      setError(t("mmFailed"));
    } finally {
      setBusy(null);
    }
  }

  async function onFile(file: File) {
    const text = await file.text();
    setOldJson(text);
    setOldName(file.name);
    setPlan(null);
    setOffsetText("");
    void call("preview", text);
  }

  function toggle(code: string) {
    if (!oldJson || !picked) return;
    const k = code.toLowerCase();
    const next = picked.includes(k) ? picked.filter((c) => c !== k) : [...picked, k];
    setPicked(next);
    void call("preview", oldJson, next, offsetValid ? offset : undefined);
  }

  const canSave =
    !!plan && !!oldJson && offsetValid && plan.added.length > 0 && (!plan.timing.mismatch || offset !== undefined);

  return (
    <div className="mt-5 border-t border-slate-100 pt-4">
      <h3 className="text-sm font-semibold text-slate-900">{t("mmTitle")}</h3>
      <p className="mt-1 text-xs text-slate-500">{t("mmHint")}</p>
      <label className={`${btn} mt-2 cursor-pointer`}>
        {busy === "preview" ? <Loader2 size={16} className="animate-spin" /> : <Merge size={16} />}
        {t("mmChoose")}
        <input
          type="file"
          accept=".json,application/json"
          className="hidden"
          disabled={busy !== null}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onFile(f);
            e.target.value = "";
          }}
        />
      </label>
      {oldName && <span className="ml-3 text-xs text-slate-500">{oldName}</span>}
      {error && <p role="alert" className="mt-2 whitespace-pre-wrap text-sm text-red-600">{error}</p>}
      {note && <p className="mt-2 text-sm text-green-700">{note}</p>}
      {plan && picked && (
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
          {plan.fixture_mismatch && (
            <p className="mb-2 text-xs text-amber-700">
              {t("mmFixtureMismatch", { master: plan.fixture_mismatch.master, item: plan.fixture_mismatch.item })}
            </p>
          )}
          <p className="text-xs text-slate-500">{t("mmPick")}</p>
          <ul className="mt-1 max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white">
            {plan.types.map((s) => (
              <li key={s.code}>
                <label className="flex items-center gap-2 px-3 py-1.5">
                  <input
                    type="checkbox"
                    checked={picked.includes(s.code.toLowerCase())}
                    disabled={busy !== null}
                    onChange={() => toggle(s.code)}
                  />
                  <span className="text-slate-900">{s.name}</span>
                  <span className="text-xs text-slate-500">{s.count}</span>
                  <span className={`ml-auto text-xs ${s.inCurrent ? "text-slate-500" : "text-green-700"}`}>
                    {s.inCurrent ? t("mmHas", { count: s.currentCount }) : t("mmMissing")}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-3 text-xs">
            {plan.timing.medianOffset === null ? (
              <p className="text-slate-500">{t("mmTimingUnknown", { pairs: plan.timing.pairs })}</p>
            ) : plan.timing.mismatch ? (
              <p className="text-amber-700">
                {t("mmTimingMismatch", {
                  seconds: plan.timing.medianOffset,
                  pairs: plan.timing.pairs,
                  agree: Math.round((plan.timing.agreement ?? 0) * 100),
                })}
              </p>
            ) : (
              <p className="text-slate-500">{t("mmTimingOk", { pairs: plan.timing.pairs })}</p>
            )}
            <label className="mt-1 block text-slate-700">
              {t("mmOffset")}
              <input
                className="ml-2 w-24 rounded-lg border border-slate-300 px-2 py-1 text-sm"
                inputMode="decimal"
                value={offsetText}
                placeholder={plan.timing.suggestedOffset !== null ? String(plan.timing.suggestedOffset) : "0"}
                onChange={(e) => setOffsetText(e.target.value)}
                onBlur={() => oldJson && offsetValid && void call("preview", oldJson, picked, offset)}
              />
              {plan.timing.mismatch && offset === undefined && <span className="ml-2 text-amber-700">{t("mmOffsetNeeded")}</span>}
            </label>
          </div>
          <p className="mt-3">
            {plan.added.length === 0
              ? t("mmNothing")
              : plan.added.map((a) => `${a.name} +${a.count}`).join(", ")}
          </p>
          <p className="text-xs text-slate-500">
            {t("mmTotals", { before: plan.totalBefore, after: plan.totalAfter, dup: plan.skippedDuplicates })}
          </p>
          <button
            type="button"
            className={`${btn} mt-3`}
            disabled={!canSave || busy !== null}
            onClick={() => oldJson && void call("save", oldJson, picked, offset)}
          >
            {busy === "save" ? <Loader2 size={16} className="animate-spin" /> : null}
            {t("mmSave")}
          </button>
        </div>
      )}
    </div>
  );
}
