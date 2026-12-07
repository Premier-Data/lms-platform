"use client";

import { useTranslations } from "next-intl";

// Shown when the comparer fails on a file it cannot read, instead of a white page.
export default function CompareError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("accuracyCompare");
  console.error("comparison page failed", error);
  return (
    <div className="mx-auto max-w-xl rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
      <h1 className="text-lg font-semibold text-red-800">{t("page.errorTitle")}</h1>
      <p className="mt-2 text-sm text-red-700">{t("page.errorBody")}</p>
      <button
        type="button"
        onClick={reset}
        className="mt-4 rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-800 hover:bg-red-100"
      >
        {t("page.retry")}
      </button>
    </div>
  );
}