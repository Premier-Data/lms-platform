import Link from "next/link";
import { ClipboardCheck, ListChecks, Layers, Copy } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadItems } from "@/lib/accuracy/admin-data";
import { CreateAccuracyItemButton } from "@/components/create-accuracy-item-button";
import { AccuracyMasterImportButton } from "@/components/accuracy-master-import-button";
import { AccuracyXmlWindowBackfill } from "@/components/accuracy-xml-window-backfill";
import { AccuracyLibraryGrid } from "@/components/accuracy-library-grid";

export const dynamic = "force-dynamic";

const linkBtn =
  "inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50";

export default async function AccuracyBuilderPage() {
  const t = await getTranslations("accuracyBuilder");
  const admin = createAdminClient();
  const items = await loadItems(admin);

  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Accuracy Builder
          </h1>
          <p className="mt-2 text-slate-500">
            Set up specific stat checks, golden games and practice games. Add them to a learning
            path in Learning Paths.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/admin/accuracy/structure" className={linkBtn}>
            <Layers size={18} />
            {t("linkLabel")}
          </Link>
          <Link href="/admin/accuracy/grade" className={linkBtn}>
            <ClipboardCheck size={18} />
            Grading
          </Link>
          <Link href="/admin/accuracy/progress" className={linkBtn}>
            <ListChecks size={18} />
            Progress
          </Link>
          <Link href="/admin/accuracy/bulk" className={linkBtn}>
            <Copy size={18} />
            {t("bulkLink")}
          </Link>
          <AccuracyMasterImportButton
            checks={items.map((i) => ({
              id: i.id,
              title: i.title,
              detail: [i.sportName, i.roundName, i.categoryName].filter(Boolean).join(" / "),
              masterFileName: i.masterFileName,
            }))}
          />
          <AccuracyXmlWindowBackfill />
          <CreateAccuracyItemButton />
        </div>
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-20 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-100">
            <ClipboardCheck size={30} className="text-slate-500" />
          </div>
          <h2 className="mt-5 text-lg font-semibold text-slate-900">No accuracy items yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
            Create your first item, add the game video URL and upload its master JSON.
          </p>
          <div className="mt-6">
            <CreateAccuracyItemButton label="Create your first item" />
          </div>
        </div>
      ) : (
        <AccuracyLibraryGrid
          items={items.map((i) => ({
            id: i.id,
            kind: i.kind,
            title: i.title,
            sportName: i.sportName,
            roundName: i.roundName,
            categoryName: i.categoryName,
            hasMaster: i.hasMaster,
            hasVideo: Boolean(i.video_url),
            fixtureUid: i.fixture_uid,
            usedInPaths: i.usedInPaths,
          }))}
        />
      )}
    </div>
  );
}
