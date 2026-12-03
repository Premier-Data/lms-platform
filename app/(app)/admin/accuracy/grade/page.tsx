import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  KIND_LABEL,
  loadPathLearners,
  loadPathSteps,
  stepLabel,
} from "@/lib/accuracy/admin-data";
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
    <div className="mx-auto max-w-4xl">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Accuracy grading
          </h1>
          <div className="mt-3 h-1 w-12 rounded-full bg-pd-red" />
          <p className="mt-4 text-slate-500">
            Upload a learner&apos;s JSON for a step. It is compared with the master of the step&apos;s accuracy
            item on the server and recorded as a new attempt. The latest attempt is the learner&apos;s
            current score.
          </p>
        </div>
        <div className="flex gap-4">
          <Link
            href="/admin/accuracy"
            className="text-sm font-medium text-pd-red hover:underline"
          >
            Accuracy Builder
          </Link>
          <Link
            href="/admin/accuracy/progress"
            className="text-sm font-medium text-pd-red hover:underline"
          >
            Progress matrix
          </Link>
        </div>
      </div>
      {paths.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-400">
          No learning path has accuracy items yet. Add items from the Accuracy Builder to a path in
          Learning Paths.
        </p>
      ) : (
        <AccuracyGradeForm paths={paths} initialPathId={path} initialUserId={user} />
      )}
    </div>
  );
}
