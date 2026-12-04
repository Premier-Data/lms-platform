"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Search } from "lucide-react";
import {
  filterStats,
  groupStats,
  toggleGroup,
  toggleOne,
  toggleVisible,
  type PickerStat,
} from "@/lib/accuracy/stat-picker";

const inputCls =
  "rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-pd-red focus:outline-none";
const linkBtn = "text-xs font-medium text-pd-red hover:underline disabled:opacity-50";

// Checkbox list of one sport's stats, grouped, with search and per-group select all.
// Group buttons only act on the rows the search currently shows.
export function AccuracyStatPicker({
  stats,
  value,
  onChange,
  disabled,
}: {
  stats: PickerStat[];
  value: string[];
  onChange: (codes: string[]) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("accuracyBuilder");
  const [query, setQuery] = useState("");
  const visible = useMemo(() => filterStats(stats, query), [stats, query]);
  const groups = useMemo(() => groupStats(visible), [visible]);
  const chosen = useMemo(() => new Set(value.map((c) => c.toLowerCase())), [value]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            className={`${inputCls} pl-8`}
            placeholder={t("searchStats")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <span className="text-sm text-slate-600">{t("selectedCount", { count: value.length })}</span>
        <button
          type="button"
          className={linkBtn}
          disabled={disabled}
          onClick={() => onChange(toggleVisible(stats, value, visible, true))}
        >
          {t("selectAllVisible")}
        </button>
        <button
          type="button"
          className={linkBtn}
          disabled={disabled}
          onClick={() => onChange(toggleVisible(stats, value, visible, false))}
        >
          {t("clearAll")}
        </button>
      </div>
      {stats.length === 0 && <p className="text-sm text-slate-500">{t("statListEmpty")}</p>}
      {stats.length > 0 && visible.length === 0 && (
        <p className="text-sm text-slate-500">{t("noMatches")}</p>
      )}
      <div className="max-h-[28rem] space-y-4 overflow-y-auto rounded-xl border border-slate-200 bg-white p-4">
        {groups.map((g) => (
          <div key={g.group}>
            <div className="mb-1.5 flex items-center gap-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">{g.group}</h4>
              <button
                type="button"
                className={linkBtn}
                disabled={disabled}
                onClick={() => onChange(toggleGroup(stats, value, visible, g.group, true))}
              >
                {t("selectAllGroup")}
              </button>
              <button
                type="button"
                className={linkBtn}
                disabled={disabled}
                onClick={() => onChange(toggleGroup(stats, value, visible, g.group, false))}
              >
                {t("clearGroup")}
              </button>
            </div>
            <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
              {g.stats.map((s) => (
                <label key={s.code} className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={chosen.has(s.code.toLowerCase())}
                    disabled={disabled}
                    onChange={() => onChange(toggleOne(stats, value, s.code))}
                  />
                  <span>
                    {s.name} <span className="text-xs text-slate-400">({s.code})</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}