"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { AccuracyItemCard, type LibraryItem } from "@/components/accuracy-item-card";

type KindFilter = "all" | LibraryItem["kind"];

const KIND_CHIPS: { value: KindFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "specific_stats", label: "Specific stats" },
  { value: "golden_accuracy", label: "Golden accuracy" },
  { value: "practice", label: "Practice game" },
];

const chip = (active: boolean) =>
  `rounded-lg px-3 py-1.5 text-sm font-medium transition ${
    active ? "bg-pd-red text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
  }`;

export function AccuracyLibraryGrid({ items }: { items: LibraryItem[] }) {
  const t = useTranslations("accuracyBuilder");
  const [kind, setKind] = useState<KindFilter>("all");
  const [round, setRound] = useState<string>("all");
  const [sport, setSport] = useState<string>("all");
  const sports = useMemo(
    () =>
      Array.from(new Set(items.map((i) => i.sportName).filter((n): n is string => Boolean(n)))).sort(
        (a, b) => a.localeCompare(b)
      ),
    [items]
  );

  const rounds = useMemo(
    () =>
      Array.from(new Set(items.map((i) => i.roundName).filter((n): n is string => Boolean(n)))).sort(
        (a, b) => a.localeCompare(b)
      ),
    [items]
  );

  const filtered = useMemo(
    () =>
      items.filter(
        (i) =>
          (kind === "all" || i.kind === kind) &&
          (round === "all" || i.roundName === round) &&
          (sport === "all" || i.sportName === sport)
      ),
    [items, kind, round, sport]
  );

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
          Type
        </span>
        {KIND_CHIPS.map((c) => (
          <button key={c.value} onClick={() => setKind(c.value)} className={chip(kind === c.value)}>
            {c.label}
          </button>
        ))}
      </div>
      {sports.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
            {t("filterSport")}
          </span>
          <button onClick={() => setSport("all")} className={chip(sport === "all")}>
            {t("all")}
          </button>
          {sports.map((s) => (
            <button key={s} onClick={() => setSport(s)} className={chip(sport === s)}>
              {s}
            </button>
          ))}
        </div>
      )}
      {rounds.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
            Round
          </span>
          <button onClick={() => setRound("all")} className={chip(round === "all")}>
            All
          </button>
          {rounds.map((r) => (
            <button key={r} onClick={() => setRound(r)} className={chip(round === r)}>
              {r}
            </button>
          ))}
        </div>
      )}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center text-sm text-slate-500">
          No accuracy items match this filter.
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((item) => (
            <AccuracyItemCard key={item.id} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}
