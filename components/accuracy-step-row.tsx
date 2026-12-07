import Link from "next/link";
import { useTranslations } from "next-intl";
import { CheckCircle2, Lock, Target } from "lucide-react";

export type StepResultView = {
  accuracy: number;
  master_total: number;
  exact: number;
  wrong_stat: number;
  wrong_player: number;
  wrong_team: number;
  missed: number;
  extra: number;
  category_breakdown: unknown;
};

export type AccuracyStepView = {
  id: string;
  kind: "specific_stats" | "golden_accuracy" | "practice";
  title: string;
  video_url: string | null;
  sportName?: string | null;
  roundName: string | null;
  categoryName: string | null;
  complete: boolean;
  signedOff: boolean;
  attempts: number;
  current: StepResultView | null;
  /** Every attempt of the learner on this step, newest first. Each links to its comparison. */
  attemptList?: { check_no: number; created_at: string; accuracy: number }[];
  locked: boolean;
};

type Category = { category: string; total: number; exact: number; accuracy: number };

const pct = (f: number) => `${(f * 100).toFixed(1)}%`;

// Read-only row for one accuracy step on the learner's path. It only shows the
// learner's own latest score, counts and per-category figures. No JSON and no
// row-level answers are passed to it.
export function AccuracyStepRow({ step }: { step: AccuracyStepView }) {
  const t = useTranslations("accuracySteps");
  const tc = useTranslations("courses");
  const cats: Category[] = Array.isArray(step.current?.category_breakdown)
    ? (step.current!.category_breakdown as Category[])
    : [];

  if (step.locked) {
    return (
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white opacity-60 shadow-sm">
        <div className="flex h-36 items-center justify-center bg-gradient-to-br from-slate-200 to-slate-300">
          <Lock size={32} className="text-slate-400" />
        </div>
        <div className="p-5">
          <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-500">
            {t("locked")}
          </span>
          <h2 className="mt-3 font-semibold text-slate-700">{step.title}</h2>
          <p className="mt-1 text-xs text-slate-400">{tc("lockedStepHint")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex h-36 items-center justify-center bg-gradient-to-br from-pd-navy to-pd-navy-surface">
        {step.complete ? (
          <CheckCircle2 size={36} className="text-white/80" />
        ) : (
          <Target size={36} className="text-white/70" />
        )}
      </div>
      <div className="p-5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${
              step.complete ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-600"
            }`}
          >
            {step.complete ? t("completed") : t("notStarted")}
          </span>
          <span className="inline-flex rounded-full bg-pd-red/10 px-2.5 py-1 text-xs font-medium text-pd-red">
            {t(step.kind)}
          </span>
          {step.sportName && (
            <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
              {t("sport")}: {step.sportName}
            </span>
          )}
          {step.roundName && (
            <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
              {t("round")}: {step.roundName}
            </span>
          )}
          {step.categoryName && (
            <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
              {t("category")}: {step.categoryName}
            </span>
          )}
        </div>
        <h2 className="mt-3 font-semibold text-slate-900">{step.title}</h2>

        {step.current ? (
          <div className="mt-3">
            <p className="text-xs text-slate-500">{t("currentScore")}</p>
            <p className="text-2xl font-bold text-slate-900">{pct(step.current.accuracy)}</p>
            <p className="text-xs text-slate-400">{t("attempts", { count: step.attempts })}</p>
            {step.attemptList && step.attemptList.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs">
                {step.attemptList.map((a, i) => (
                  <li key={a.check_no} className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">
                      {t("attemptLabel", { number: step.attemptList!.length - i })}{" "}
                      <span className="tabular-nums text-slate-700">{pct(a.accuracy)}</span>
                    </span>
                    <Link
                      href={`/accuracy/compare?check=${a.check_no}`}
                      className="font-medium text-pd-red hover:underline"
                    >
                      {t("openComparison")}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer font-medium text-pd-red">
                {t("breakdown")}
              </summary>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1">
                {(
                  [
                    ["masterEvents", step.current.master_total],
                    ["exact", step.current.exact],
                    ["wrongStat", step.current.wrong_stat],
                    ["wrongPlayer", step.current.wrong_player],
                    ["wrongTeam", step.current.wrong_team],
                    ["missed", step.current.missed],
                    ["extra", step.current.extra],
                  ] as const
                ).map(([key, value]) => (
                  <div key={key} className="flex justify-between gap-2">
                    <dt className="text-slate-500">{t(key)}</dt>
                    <dd className="font-medium tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
              {cats.length > 0 && (
                <table className="mt-3 w-full text-xs">
                  <thead className="text-left text-slate-500">
                    <tr>
                      <th className="py-1 font-medium">{t("categoryColumn")}</th>
                      <th className="py-1 font-medium">{t("exact")}</th>
                      <th className="py-1 font-medium">{t("accuracyColumn")}</th>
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
            </details>
          </div>
        ) : (
          <p className="mt-3 text-sm text-slate-500">
            {step.signedOff ? t("signedOff") : t("noScoreYet")}
          </p>
        )}
        {step.current && step.signedOff && (
          <p className="mt-2 text-xs text-slate-400">{t("signedOff")}</p>
        )}

        {step.video_url && (
          <div className="mt-4">
            <p className="mb-1 text-xs font-medium text-slate-500">{t("watchGame")}</p>
            <video
              src={step.video_url}
              controls
              preload="none"
              className="w-full rounded-lg bg-black"
            />
          </div>
        )}
      </div>
    </div>
  );
}
