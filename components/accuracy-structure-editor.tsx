"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ArrowLeft } from "lucide-react";
import { AccuracyTemplatesEditor } from "@/components/accuracy-templates-editor";
import { AccuracyRoundsEditor } from "@/components/accuracy-rounds-editor";

const ghostCls =
  "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100";

const tab = (active: boolean) =>
  `rounded-lg px-4 py-2 text-sm font-medium transition ${
    active ? "bg-pd-red text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
  }`;

export function AccuracyStructureEditor() {
  const t = useTranslations("accuracyBuilder");
  const [active, setActive] = useState<"templates" | "rounds">("templates");

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div>
        <Link href="/admin/accuracy" className={ghostCls}>
          <ArrowLeft size={16} /> {t("backToBuilder")}
        </Link>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">{t("title")}</h1>
        <div className="mt-3 h-1 w-12 rounded-full bg-pd-red" />
        <p className="mt-4 text-slate-500">{t("subtitle")}</p>
      </div>
      <div className="flex gap-2">
        <button className={tab(active === "templates")} onClick={() => setActive("templates")}>
          {t("tabTemplates")}
        </button>
        <button className={tab(active === "rounds")} onClick={() => setActive("rounds")}>
          {t("tabRounds")}
        </button>
      </div>
      {active === "templates" ? <AccuracyTemplatesEditor /> : <AccuracyRoundsEditor />}
    </div>
  );
}