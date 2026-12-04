import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  KIND_LABEL,
  loadEvaluations,
  loadPathLearners,
  loadPathSteps,
  stepLabel,
} from "@/lib/accuracy/admin-data";
import { buildMasterGrading } from "@/lib/accuracy/master-grading";
import { AccuracyMasterGrade } from "@/components/accuracy-master-grade";
import {
  AccuracyGradeForm,
  type GradePath,
} from "@/components/accuracy-grade-form";

export const dynamic = "force-dynamic";

export default async function AccuracyGradePage({
  searchParams,
}: {
  searchParams: Promise<{ path?: string; user?: string }>;
}) {
  const { path, user } = await searchParams;
  const t = await getTranslations("accuracyBuilder");
  const admin = createAdminClient();
  const { data: pathRows } = await admin
    .from("learning_paths")
    .select("id, title")
    .order("title");
  const pathIds = (pathRows ?? []).map((p) => p.id as string);
  const [steps, learners] = await Promise.all([
    loadPathSteps(admin, pathIds),
    loadPathLearners(admin, pathIds),
  ]);
  const userIds = [...new Set([...learners.values()].flatMap((l) => l.map((x) => x.id)))];
  const evals = await loadEvaluations(admin, steps, userIds);
  const master = buildMasterGrading(
    (pathRows ?? []).map((p) => ({ id: p.id as string, title: p.title as string })),
    steps,
    learners,
    evals
  );

  const paths: GradePath[] = (pathRows ?? [])
    .map((p) => ({
      id: p.id as string,
      title: p.title as string,
      steps: steps
        .filter((s) => s.path_id === p.id)
        .map((s) => ({
          id: s.id,
          path_id: s.path_id,
          label: stepLabel(s),
          kindLabel: KIND_LABEL[s.kind],
          hasMaster: s.hasMaster,
        })),
      learners: learners.get(p.id as string) ?? [],
    }))
    .filter((p) => p.steps.length > 0);

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            {t("mgTitle")}
          </h1>
          <div className="mt-3 h-1 w-12 rounded-full bg-pd-red" />
          <p className="mt-4 max-w-3xl text-slate-500">{t("mgIntro")}</p>
        </div>
        <div className="flex gap-4">
          <Link
            href="/admin/accuracy"
            className="text-sm font-medium text-pd-red hover:underline"
          >
            {t("mgBuilderLink")}
          </Link>
          <Link
            href="/admin/accuracy/progress"
            className="text-sm font-medium text-pd-red hover:underline"
          >
            {t("mgProgressLink")}
          </Link>
        </div>
      </div>
      {paths.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-400">
          {t("mgNoChecks")}
        </p>
      ) : (
        <div className="space-y-10">
          <AccuracyMasterGrade paths={master} initialPathId={path} initialUserId={user} />
          <details open={!!user} className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
            <summary className="cursor-pointer text-lg font-semibold text-slate-900">
              {t("mgSingleTitle")}
            </summary>
            <div className="mt-4">
              <AccuracyGradeForm paths={paths} initialPathId={path} initialUserId={user} />
            </div>
          </details>
        </div>
      )}
    </div>
  );
}
