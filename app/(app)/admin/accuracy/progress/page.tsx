import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  KIND_LABEL,
  loadEvaluations,
  loadPathLearners,
  loadPathSteps,
  pct,
  stepLabel,
} from "@/lib/accuracy/admin-data";
import { AccuracySignoffButtons } from "@/components/accuracy-signoff-buttons";

export const dynamic = "force-dynamic";

export default async function AccuracyProgressPage({
  searchParams,
}: {
  searchParams: Promise<{ path?: string }>;
}) {
  const { path } = await searchParams;
  const admin = createAdminClient();
  const { data: pathRows } = await admin
    .from("learning_paths")
    .select("id, title")
    .order("title");
  const allPathIds = (pathRows ?? []).map((p) => p.id as string);
  const allSteps = await loadPathSteps(admin, allPathIds);
  const withSteps = (pathRows ?? []).filter((p) =>
    allSteps.some((s) => s.path_id === p.id)
  );
  const current = withSteps.find((p) => p.id === path) ?? withSteps[0];

  const steps = current ? allSteps.filter((s) => s.path_id === current.id) : [];
  const learners = current
    ? ((await loadPathLearners(admin, [current.id as string])).get(current.id as string) ?? [])
    : [];
  const evals = await loadEvaluations(
    admin,
    steps,
    learners.map((l) => l.id)
  );

  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-6">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">
          Accuracy progress
        </h1>
        <div className="mt-3 h-1 w-12 rounded-full bg-pd-red" />
        <p className="mt-4 text-slate-500">
          Learners by accuracy steps (library items placed in the path). Each cell shows the current (latest) score and the
          number of attempts. A step is complete after one graded attempt or a sign-off.
        </p>
      </div>

      {withSteps.length === 0 || !current ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-400">
          No learning path has accuracy steps yet.
        </p>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-2">
            {withSteps.map((p) => (
              <Link
                key={p.id}
                href={`/admin/accuracy/progress?path=${p.id}`}
                className={`rounded-full px-3 py-1 text-sm font-medium ${
                  p.id === current.id
                    ? "bg-pd-red text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {p.title}
              </Link>
            ))}
          </div>

          {learners.length === 0 ? (
            <p className="text-sm text-slate-500">No learners are assigned to this path.</p>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="sticky left-0 bg-slate-50 px-4 py-3">Learner</th>
                    {steps.map((s) => (
                      <th key={s.id} className="min-w-44 px-4 py-3 align-bottom">
                        <span className="block text-[10px] text-slate-400">
                          {KIND_LABEL[s.kind]}
                        </span>
                        {stepLabel(s)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {learners.map((l) => (
                    <tr key={l.id}>
                      <td className="sticky left-0 bg-white px-4 py-3 font-medium text-slate-900">
                        <Link
                          href={`/admin/learners/${l.id}`}
                          className="hover:text-pd-red"
                        >
                          {l.name}
                        </Link>
                      </td>
                      {steps.map((s) => {
                        const ev = evals.get(`${s.id}:${l.id}`);
                        return (
                          <td key={s.id} className="px-4 py-3 align-top">
                            <p
                              className={`text-xs font-medium ${
                                ev?.complete ? "text-green-700" : "text-slate-400"
                              }`}
                            >
                              {ev?.complete ? "Completed" : "Not started"}
                              {ev?.signedOff ? " (signed off)" : ""}
                            </p>
                            <p className="font-semibold tabular-nums text-slate-900">
                              {ev?.current ? pct(ev.current.accuracy) : "-"}
                              <span className="ml-1 text-xs font-normal text-slate-400">
                                {ev?.attempts ?? 0} attempt{ev?.attempts === 1 ? "" : "s"}
                              </span>
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-2">
                              <Link
                                href={`/admin/accuracy/grade?path=${current.id}&user=${l.id}`}
                                className="text-xs font-medium text-pd-red hover:underline"
                              >
                                Grade
                              </Link>
                              <AccuracySignoffButtons
                                stepId={s.id}
                                userId={l.id}
                                signedOff={ev?.signedOff ?? false}
                              />
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
