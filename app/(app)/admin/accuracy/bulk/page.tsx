import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { AccuracyBulkCreate } from "@/components/accuracy-bulk-create";

export default async function AccuracyBulkCreatePage() {
  const t = await getTranslations("accuracyBuilder");
  return (
    <div className="mx-auto max-w-3xl">
      <Link
        href="/admin/accuracy"
        className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-slate-900"
      >
        <ArrowLeft size={18} />
        {t("bulkBack")}
      </Link>
      <div className="rounded-2xl border border-slate-200 bg-white p-8">
        <h1 className="text-2xl font-bold text-slate-900">{t("bulkTitle")}</h1>
        <p className="mt-2 text-sm text-slate-500">{t("bulkIntro")}</p>
        <div className="mt-8">
          <AccuracyBulkCreate />
        </div>
      </div>
    </div>
  );
}
