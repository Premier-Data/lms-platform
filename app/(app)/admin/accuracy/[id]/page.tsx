import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadItems } from "@/lib/accuracy/admin-data";
import { isUuid } from "@/lib/accuracy/structure";
import { AccuracyItemForm } from "@/components/accuracy-item-form";
import { AccuracyMasterUpload } from "@/components/accuracy-master-upload";
import { AccuracyCoderFetch } from "@/components/accuracy-coder-fetch";
import { AccuracyItemDelete } from "@/components/accuracy-item-delete";

export const dynamic = "force-dynamic";

export default async function AccuracyItemPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const admin = createAdminClient();
  const item = (await loadItems(admin)).find((i) => i.id === id);
  if (!item) notFound();

  const { data: steps } = await admin
    .from("path_accuracy_steps")
    .select("path_id")
    .eq("item_id", id);
  const pathIds = [...new Set((steps ?? []).map((s) => s.path_id as string))];
  const { data: paths } = pathIds.length
    ? await admin.from("learning_paths").select("id, title").in("id", pathIds)
    : { data: [] as { id: string; title: string }[] };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        href="/admin/accuracy"
        className="inline-flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-slate-900"
      >
        <ArrowLeft size={18} />
        Back to Accuracy Builder
      </Link>
      <div className="rounded-2xl border border-slate-200 bg-white p-8">
        <h1 className="text-2xl font-bold text-slate-900">{item.title}</h1>
        {item.fixture_uid && <p className="mt-1 text-sm text-slate-500">Fixture ID {item.fixture_uid}</p>}
        <div className="mt-6">
          <AccuracyItemForm
            item={{
              id: item.id,
              kind: item.kind,
              sport_id: item.sport_id,
              title: item.title,
              round_id: item.round_id,
              category_id: item.category_id,
              video_url: item.video_url,
              fixture_uid: item.fixture_uid,
            }}
          />
        </div>
      </div>
      <AccuracyMasterUpload
        itemId={item.id}
        fileName={item.masterFileName}
        uploadedAt={item.masterUploadedAt}
        matchSlug={item.match_slug}
        fixtureUid={item.fixture_uid}
      />
      <AccuracyCoderFetch itemId={item.id} fixtureUid={item.fixture_uid} hasMaster={item.hasMaster} />
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold text-slate-900">Used in learning paths</h2>
        {(paths ?? []).length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">
            Not in any path yet. Add it from Learning Paths.
          </p>
        ) : (
          <ul className="mt-3 space-y-1.5 text-sm">
            {(paths ?? []).map((p) => (
              <li key={p.id} className="text-slate-700">
                {p.title}
              </li>
            ))}
          </ul>
        )}
        <Link
          href="/admin/learning-paths"
          className="mt-3 inline-block text-sm font-medium text-pd-red hover:underline"
        >
          Go to Learning Paths
        </Link>
      </div>
      <AccuracyItemDelete itemId={item.id} title={item.title} />
    </div>
  );
}
