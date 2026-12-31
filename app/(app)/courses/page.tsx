import Link from "next/link";
import { getTranslations, getLocale } from "next-intl/server";
import { fetchCourseTitleMap, tx } from "@/lib/translations";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { syncUserPathAssignments } from "@/lib/path-course-sync";
import { BookOpen, Calendar, Lock, CheckCircle2, Route } from "lucide-react";
import { evaluateLearnerPath } from "@/lib/accuracy/learner-paths";
import { whenLive } from "@/lib/accuracy/live-results";
import {
  AccuracyStepRow,
  type StepResultView,
} from "@/components/accuracy-step-row";

type CourseInfo = {
  id: string;
  title: string;
  description: string | null;
  thumbnail_url: string | null;
  course_category_links?: {
    course_categories: { name: string } | { name: string }[] | null;
  }[];
};

type Assignment = {
  id: string;
  status: string | null;
  due_date: string | null;
  course_id: string;
  courses: CourseInfo | CourseInfo[] | null;
};

function extractCategoryNames(course: CourseInfo | null): string[] {
  const links = course?.course_category_links;
  if (!Array.isArray(links)) return [];
  return links
    .map((link) => {
      const cc = link.course_categories;
      if (Array.isArray(cc)) return cc[0]?.name;
      return cc?.name;
    })
    .filter((n): n is string => Boolean(n));
}

const statusStyles: Record<string, string> = {
  completed: "bg-green-100 text-green-700",
  in_progress: "bg-amber-100 text-amber-700",
  not_started: "bg-slate-100 text-slate-600",
};

export default async function CoursesPage() {
  const t = await getTranslations("courses");
  const locale = await getLocale();
  const statusLabels: Record<string, string> = {
    completed: t("statusCompleted"),
    in_progress: t("statusInProgress"),
    not_started: t("statusNotStarted"),
  };
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) await syncUserPathAssignments(createAdminClient(), user.id);

  // Get all assignments with course data
  const { data: assignments } = await supabase
    .from("course_assignments")
    .select(
      `
      id,
      status,
      due_date,
      course_id,
      courses (
        id,
        title,
        description,
        thumbnail_url,
        course_category_links (
          course_categories ( name )
        )
      )
    `
    )
    .eq("user_id", user?.id ?? "");

  // Get learning path assignments for this user
  const { data: pathAssignments } = await supabase
    .from("learning_path_assignments")
    .select("path_id")
    .eq("user_id", user?.id ?? "");

  const pathIds = (pathAssignments ?? []).map((pa) => pa.path_id);

  // Get paths + their ordered courses
  const { data: paths } =
    pathIds.length > 0
      ? await supabase
          .from("learning_paths")
          .select("id, title, description")
          .in("id", pathIds)
      : { data: [] };

  const { data: pathCourses } =
    pathIds.length > 0
      ? await supabase
          .from("learning_path_courses")
          .select("path_id, course_id, position")
          .in("path_id", pathIds)
          .order("position", { ascending: true })
      : { data: [] };

  // Fetch course details for ALL courses in the assigned paths (even ones the
  // learner doesn't have an individual assignment for yet), so locked/upcoming
  // path courses still render.
  const pathCourseIds = [
    ...new Set((pathCourses ?? []).map((pc) => pc.course_id)),
  ];
  const { data: pathCourseDetails } =
    pathCourseIds.length > 0
      ? await supabase
          .from("courses")
          .select(
            "id, title, description, thumbnail_url, course_category_links ( course_categories ( name ) )"
          )
          .in("id", pathCourseIds)
      : { data: [] };

  // Accuracy steps in the assigned paths, with this learner's own results and
  // sign-offs. All reads go through RLS (own rows only); the master and learner
  // JSON tables are not touched. If the tables do not exist yet the queries
  // return no data and paths render as before.
  const { data: accStepsRaw } =
    pathIds.length > 0
      ? await supabase
          .from("path_accuracy_steps")
          .select(
            "id, path_id, item_id, after_course_position, seq, pass_mark, accuracy_items ( kind, title, video_url, round_id, category_id )"
          )
          .in("path_id", pathIds)
      : { data: [] };
  // Each step points at a library item; flatten the item fields onto the step.
  // The step id (not the item id) stays the key for results and sign-offs.
  const accSteps = (accStepsRaw ?? []).flatMap((s) => {
    const item = Array.isArray(s.accuracy_items)
      ? s.accuracy_items[0]
      : s.accuracy_items;
    if (!item) return [];
    return [
      {
        id: s.id as string,
        item_id: s.item_id as string,
        path_id: s.path_id as string,
        kind: item.kind as string,
        title: item.title as string,
        video_url: (item.video_url as string | null) ?? null,
        round_id: (item.round_id as string | null) ?? null,
        category_id: (item.category_id as string | null) ?? null,
        after_course_position: s.after_course_position as number,
        seq: s.seq as number,
        pass_mark: (s.pass_mark as number | null) ?? null,
      },
    ];
  });
  const accStepIds = (accSteps ?? []).map((s) => s.id as string);
  // Sport of each item, read on its own so a missing sports table (migration
  // 008 not run) only hides the badge and never the steps.
  const accItemIds = [...new Set(accSteps.map((s) => s.item_id))];
  const { data: accSportRows } =
    accItemIds.length > 0
      ? await supabase
          .from("accuracy_items")
          .select("id, accuracy_sports ( name )")
          .in("id", accItemIds)
      : { data: [] };
  const accSportName = new Map<string, string>();
  for (const r of accSportRows ?? []) {
    const sp = Array.isArray(r.accuracy_sports) ? r.accuracy_sports[0] : r.accuracy_sports;
    if (sp?.name) accSportName.set(r.id as string, sp.name as string);
  }
  const accRoundIds = [
    ...new Set((accSteps ?? []).map((s) => s.round_id).filter(Boolean)),
  ] as string[];
  const accCategoryIds = [
    ...new Set((accSteps ?? []).map((s) => s.category_id).filter(Boolean)),
  ] as string[];
  const [
    { data: accRounds },
    { data: accCategories },
    { data: accResults },
    { data: accProgress },
  ] = accStepIds.length > 0
    ? await Promise.all([
        accRoundIds.length > 0
          ? supabase.from("accuracy_rounds").select("id, name").in("id", accRoundIds)
          : Promise.resolve({ data: [] as { id: string; name: string }[] }),
        accCategoryIds.length > 0
          ? supabase
              .from("accuracy_stat_categories")
              .select("id, name")
              .in("id", accCategoryIds)
          : Promise.resolve({ data: [] as { id: string; name: string }[] }),
        // A deleted check does not count (see live-results.ts).
        whenLive((live) => {
          const q = supabase
            .from("accuracy_results")
            .select(
              "id, check_no, step_id, created_at, accuracy, master_total, exact, wrong_stat, wrong_player, wrong_team, missed, extra, category_breakdown"
            )
            .eq("user_id", user?.id ?? "")
            .in("step_id", accStepIds);
          return live ? q.is("deleted_at", null) : q;
        }),
        supabase
          .from("path_step_progress")
          .select("step_id, signed_off_at, cleared_at")
          .eq("user_id", user?.id ?? "")
          .in("step_id", accStepIds),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }];
  const accRoundName = new Map(
    (accRounds ?? []).map((r) => [r.id as string, r.name as string])
  );
  const accCategoryName = new Map(
    (accCategories ?? []).map((c) => [c.id as string, c.name as string])
  );

  const courseDetailsMap = new Map<string, CourseInfo>();
  for (const c of pathCourseDetails ?? []) {
    courseDetailsMap.set(c.id, c as unknown as CourseInfo);
  }

  const list = (assignments ?? []) as Assignment[];

  // Vietnamese course titles/descriptions where available.
  const tmap = await fetchCourseTitleMap(
    supabase,
    [
      ...new Set([
        ...list.map((a) => a.course_id),
        ...(pathCourseIds as string[]),
      ]),
    ],
    locale
  );
  const trCourse = (c: CourseInfo): CourseInfo => ({
    ...c,
    title: tx(tmap, "course", c.id, "title", c.title) as string,
    description: tx(tmap, "course", c.id, "description", c.description) as
      | string
      | null,
  });

  // Build a map of course_id â†’ assignment for quick lookup
  const assignmentByCourse = new Map<string, Assignment>();
  for (const a of list) {
    assignmentByCourse.set(a.course_id, a);
  }

  // Determine which courses are in paths vs standalone
  const coursesInPaths = new Set<string>();
  for (const pc of pathCourses ?? []) {
    coursesInPaths.add(pc.course_id);
  }

  const standaloneCourses = list.filter(
    (a) => !coursesInPaths.has(a.course_id)
  );

  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">
          {t("title")}
        </h1>
        <div className="mt-3 h-1 w-12 rounded-full bg-pd-red" />
        <p className="mt-4 text-slate-500">
          {t("subtitle")}
        </p>
      </div>

      {/* Learning Paths */}
      {(paths ?? []).length > 0 && (
        <div className="space-y-8 mb-10">
          {(paths ?? []).map((path) => {
            const orderedCourses = (pathCourses ?? [])
              .filter((pc) => pc.path_id === path.id)
              .sort((a, b) => a.position - b.position);

            // Accuracy steps for this path, evaluated for this learner only.
            // The shared helper applies the lock rule used on every page.
            const stepsForPath = (accSteps ?? []).filter((s) => s.path_id === path.id);
            const state = evaluateLearnerPath({
              courses: orderedCourses.map((pc) => ({
                course_id: pc.course_id,
                position: pc.position,
                status: assignmentByCourse.get(pc.course_id)?.status,
              })),
              steps: stepsForPath.map((s) => ({
                id: s.id as string,
                after_course_position: s.after_course_position as number,
                seq: s.seq as number,
                pass_mark: s.pass_mark as number | null,
              })),
              results: (accResults ?? []).map((r) => ({
                id: r.id as string,
                step_id: r.step_id as string,
                created_at: r.created_at as string,
                accuracy: r.accuracy as number,
              })),
              progress: (accProgress ?? []).map((p) => ({
                step_id: p.step_id as string,
                signed_off_at: (p.signed_off_at as string | null) ?? null,
                cleared_at: (p.cleared_at as string | null) ?? null,
              })),
            });
            const pathSteps = stepsForPath.map((s) => ({
              step: s,
              ev: state.evaluations.get(s.id as string)!,
            }));
            const items = state.items;
            const completedCount = state.courseDone + state.stepDone;
            const totalCount = state.courseTotal + state.stepTotal;            return (
              <section key={path.id}>
                <div className="mb-4 flex items-center gap-3">
                  <div className="rounded-lg bg-pd-red/10 p-2 text-pd-red">
                    <Route size={20} />
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold text-slate-900">
                      {path.title}
                    </h2>
                    <p className="text-sm text-slate-500">
                      {t(pathSteps.length > 0 ? "pathProgressItems" : "pathProgress", {
                        done: completedCount,
                        total: totalCount,
                      })}
                    </p>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="mb-5 h-2 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-pd-red transition-all"
                    style={{
                      width: `${
                        totalCount > 0 ? (completedCount / totalCount) * 100 : 0
                      }%`,
                    }}
                  />
                </div>

                <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                  {items.map((item, itemIdx) => {
                    if (item.type === "step") {
                      const found = pathSteps.find(
                        ({ step }) => step.id === item.step_id
                      );
                      if (!found) return null;
                      const { step, ev } = found;
                      const current = ev.current
                        ? (accResults ?? []).find((r) => r.id === ev.current!.id)
                        : null;
                      return (
                        <AccuracyStepRow
                          key={item.key}
                          step={{
                            id: step.id as string,
                            kind: step.kind as "specific_stats" | "golden_accuracy" | "practice",
                            title: step.title as string,
                            video_url: (step.video_url as string | null) ?? null,
                            sportName: accSportName.get(step.item_id) ?? null,
                            roundName: step.round_id
                              ? (accRoundName.get(step.round_id as string) ?? null)
                              : null,
                            categoryName: step.category_id
                              ? (accCategoryName.get(step.category_id as string) ?? null)
                              : null,
                            complete: ev.complete,
                            signedOff: ev.signedOff,
                            attempts: ev.attempts,
                            current: (current as StepResultView | null) ?? null,
                            attemptList: (accResults ?? [])
                              .filter((r) => r.step_id === step.id)
                              .sort(
                                (a, b) =>
                                  Date.parse(b.created_at as string) -
                                  Date.parse(a.created_at as string)
                              )
                              .map((r) => ({
                                check_no: r.check_no as number,
                                created_at: r.created_at as string,
                                accuracy: r.accuracy as number,
                              })),
                            locked: item.locked,
                          }}
                        />
                      );
                    }
                    const idx = items
                      .slice(0, itemIdx)
                      .filter((i) => i.type === "course").length;
                    const pc = orderedCourses.find(
                      (c) => c.course_id === item.course_id
                    )!;
                    const assignment = assignmentByCourse.get(pc.course_id);
                    // Prefer full course details (available for all path
                    // courses); fall back to the assignment's joined course.
                    const rawCourse =
                      courseDetailsMap.get(pc.course_id) ??
                      (assignment
                        ? Array.isArray(assignment.courses)
                          ? assignment.courses[0]
                          : assignment.courses
                        : null);
                    const course = rawCourse ? trCourse(rawCourse) : null;

                    const status = assignment?.status ?? "not_started";

                    // Locked: the previous item in the path (course or accuracy
                    // step) must be complete.
                    const isLocked = item.locked;

                    if (!course) return null;

                    return (
                      <div key={pc.course_id} className="relative">
                        {isLocked ? (
                          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white opacity-60 shadow-sm">
                            <div className="flex h-36 items-center justify-center bg-gradient-to-br from-slate-200 to-slate-300">
                              <Lock size={32} className="text-slate-400" />
                            </div>
                            <div className="p-5">
                              <div className="flex items-center gap-2">
                                <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-500">
                                  {t("locked")}
                                </span>
                                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-200 text-[10px] font-bold text-slate-600">
                                  {idx + 1}
                                </span>
                              </div>
                              <h2 className="mt-3 font-semibold text-slate-700">
                                {course.title}
                              </h2>
                              <p className="mt-1 text-xs text-slate-400">
                                {t("lockedHint")}
                              </p>
                            </div>
                          </div>
                        ) : (
                          <Link
                            href={`/courses/${course.id}`}
                            className="group block overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-1 hover:shadow-lg"
                          >
                            <div className="flex h-36 items-center justify-center overflow-hidden bg-gradient-to-br from-pd-navy to-pd-navy-surface">
                              {course.thumbnail_url ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={course.thumbnail_url}
                                  alt={course.title}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <BookOpen
                                  size={36}
                                  className="text-white/70"
                                />
                              )}
                            </div>
                            <div className="p-5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${
                                    statusStyles[status] ??
                                    statusStyles.not_started
                                  }`}
                                >
                                  {statusLabels[status] ?? t("statusNotStarted")}
                                </span>
                                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-pd-red text-[10px] font-bold text-white">
                                  {idx + 1}
                                </span>
                                {extractCategoryNames(course).map((name) => (
                                  <span
                                    key={name}
                                    className="inline-flex rounded-full bg-pd-red/10 px-2.5 py-1 text-xs font-medium text-pd-red"
                                  >
                                    {name}
                                  </span>
                                ))}
                              </div>
                              <h2 className="mt-3 font-semibold text-slate-900">
                                {course.title}
                              </h2>
                              {course.description && (
                                <p className="mt-2 line-clamp-2 text-sm text-slate-500">
                                  {course.description}
                                </p>
                              )}
                              {assignment?.due_date && (
                                <div className="mt-3 flex items-center gap-1.5 text-xs text-slate-400">
                                  <Calendar size={14} />
                                  {t("due", {
                                    date: new Date(
                                      assignment.due_date
                                    ).toLocaleDateString(locale),
                                  })}
                                </div>
                              )}
                            </div>
                          </Link>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Standalone courses (not in any path) */}
      {standaloneCourses.length > 0 && (
        <section>
          {(paths ?? []).length > 0 && (
            <div className="mb-5">
              <h2 className="text-lg font-semibold text-slate-900">
                {t("additional")}
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                {t("additionalHint")}
              </p>
            </div>
          )}

          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {standaloneCourses.map((assignment) => {
              const rawCourse = Array.isArray(assignment.courses)
                ? assignment.courses[0]
                : assignment.courses;

              if (!rawCourse) return null;
              const course = trCourse(rawCourse);

              const status = assignment.status ?? "not_started";

              return (
                <Link
                  key={assignment.id}
                  href={`/courses/${course.id}`}
                  className="group block overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-1 hover:shadow-lg"
                >
                  <div className="flex h-36 items-center justify-center overflow-hidden bg-gradient-to-br from-pd-navy to-pd-navy-surface">
                    {course.thumbnail_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={course.thumbnail_url}
                        alt={course.title}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <BookOpen size={36} className="text-white/70" />
                    )}
                  </div>
                  <div className="p-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${
                          statusStyles[status] ?? statusStyles.not_started
                        }`}
                      >
                        {statusLabels[status] ?? t("statusNotStarted")}
                      </span>
                      {extractCategoryNames(course).map((name) => (
                        <span
                          key={name}
                          className="inline-flex rounded-full bg-pd-red/10 px-2.5 py-1 text-xs font-medium text-pd-red"
                        >
                          {name}
                        </span>
                      ))}
                    </div>
                    <h2 className="mt-3 font-semibold text-slate-900">
                      {course.title}
                    </h2>
                    {course.description && (
                      <p className="mt-2 line-clamp-2 text-sm text-slate-500">
                        {course.description}
                      </p>
                    )}
                    {assignment.due_date && (
                      <div className="mt-3 flex items-center gap-1.5 text-xs text-slate-400">
                        <Calendar size={14} />
                        {t("due", {
                          date: new Date(
                            assignment.due_date
                          ).toLocaleDateString(locale),
                        })}
                      </div>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Empty state */}
      {list.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-pd-red/10">
            <BookOpen size={28} className="text-pd-red" />
          </div>
          <h2 className="mt-4 font-semibold text-slate-900">
            {t("emptyTitle")}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
            {t("emptyHint")}
          </p>
        </div>
      )}
    </div>
  );
}
