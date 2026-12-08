// Server-only loader for the learning path report. Callers pass a service-role client and have
// already checked the admin role (the /admin layout does). Read-only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadPathLearners, loadPathSteps } from "../accuracy/admin-data";
import { whenLive } from "../accuracy/live-results";
import type { PathReportInput } from "./learning-path-report";

type DbError = { code?: string; message: string } | null;

// Reads every row, 1000 at a time (Supabase caps one request at 1000 rows).
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: DbError }>
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

type ResultRow = PathReportInput["results"][number];

/**
 * Accuracy results that count (deleted checks excluded), via the shared whenLive rule. Before
 * migration 013 the deleted_at column is missing and the query runs again without the filter.
 */
export async function fetchActiveAccuracyResults(admin: SupabaseClient, stepIds: string[]): Promise<ResultRow[]> {
  if (stepIds.length === 0) return [];
  const out: ResultRow[] = [];
  for (let from = 0; ; from += 1000) {
    const res = await whenLive((live) => {
      const q = admin
        .from("accuracy_results")
        .select("id, step_id, user_id, created_at, accuracy")
        .in("step_id", stepIds)
        .order("id", { ascending: true })
        .range(from, from + 999);
      return live ? q.is("deleted_at", null) : q;
    });
    if (res.error) throw new Error(res.error.message);
    const rows = (res.data ?? []) as ResultRow[];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

type CourseRef = { id: string; title: string };

export async function loadPathReportInputs(admin: SupabaseClient): Promise<PathReportInput[]> {
  const { data: paths, error: pErr } = await admin
    .from("learning_paths")
    .select("id, title, created_at")
    .order("created_at", { ascending: false });
  if (pErr) throw new Error(pErr.message);
  const pathList = (paths ?? []) as { id: string; title: string }[];
  if (pathList.length === 0) return [];
  const pathIds = pathList.map((p) => p.id);

  const pathCourses = await fetchAll<{
    path_id: string;
    course_id: string;
    position: number;
    courses: CourseRef | CourseRef[] | null;
  }>((f, t) =>
    admin
      .from("learning_path_courses")
      .select("path_id, course_id, position, courses ( id, title )")
      .order("position", { ascending: true })
      .order("course_id", { ascending: true })
      .range(f, t)
  );
  const courseIds = [...new Set(pathCourses.map((c) => c.course_id))];

  const modules = courseIds.length
    ? await fetchAll<{ id: string; course_id: string; position: number }>((f, t) =>
        admin.from("modules").select("id, course_id, position").in("course_id", courseIds).order("id").range(f, t)
      )
    : [];
  const moduleIds = modules.map((m) => m.id);
  const lessons = moduleIds.length
    ? await fetchAll<{ id: string; module_id: string; title: string; lesson_type: string; position: number }>((f, t) =>
        admin
          .from("lessons")
          .select("id, module_id, title, lesson_type, position")
          .in("module_id", moduleIds)
          .order("id")
          .range(f, t)
      )
    : [];
  const quizLessonIds = lessons.filter((l) => l.lesson_type === "quiz" || l.lesson_type === "assessment").map((l) => l.id);
  // Only quizzes that have questions count, as in the course gating.
  const questions = quizLessonIds.length
    ? await fetchAll<{ id: string; lesson_id: string }>((f, t) =>
        admin.from("quiz_questions").select("id, lesson_id").in("lesson_id", quizLessonIds).order("id").range(f, t)
      )
    : [];
  const gated = new Set(questions.map((q) => q.lesson_id));

  const modulePos = new Map(modules.map((m) => [m.id, m.position]));
  const moduleCourse = new Map(modules.map((m) => [m.id, m.course_id]));
  const lessonsByCourse = new Map<string, typeof lessons>();
  for (const l of lessons) {
    const cid = moduleCourse.get(l.module_id);
    if (!cid) continue;
    const list = lessonsByCourse.get(cid) ?? [];
    list.push(l);
    lessonsByCourse.set(cid, list);
  }
  for (const list of lessonsByCourse.values()) {
    list.sort((a, b) => (modulePos.get(a.module_id) ?? 0) - (modulePos.get(b.module_id) ?? 0) || a.position - b.position);
  }

  const steps = await loadPathSteps(admin, pathIds);
  const learnersByPath = await loadPathLearners(admin, pathIds);

  // Same learner rule as the Activity table: skip archived (banned) users, keep the learner role.
  const assignedIds = [...new Set([...learnersByPath.values()].flat().map((l) => l.id))];
  const keep = new Set<string>();
  if (assignedIds.length) {
    const [{ data: authList }, roleRows] = await Promise.all([
      admin.auth.admin.listUsers({ perPage: 1000 }),
      fetchAll<{ user_id: string; role: string }>((f, t) =>
        admin.from("user_roles").select("user_id, role").in("user_id", assignedIds).order("user_id").range(f, t)
      ),
    ]);
    const banned = new Set(
      (authList?.users ?? [])
        .filter((u) => {
          const b = (u as { banned_until?: string | null }).banned_until;
          return !!b && new Date(b) > new Date();
        })
        .map((u) => u.id)
    );
    const roles = new Map<string, string[]>();
    for (const r of roleRows) roles.set(r.user_id, [...(roles.get(r.user_id) ?? []), r.role]);
    for (const id of assignedIds) {
      const rs = roles.get(id);
      const isLearner = !rs || rs.length === 0 || rs.includes("learner"); // no role row defaults to learner
      const isStaff = !!rs?.some((r) => r === "admin" || r === "super_admin");
      if (!banned.has(id) && isLearner && !isStaff) keep.add(id);
    }
  }

  const assignments = courseIds.length
    ? await fetchAll<PathReportInput["assignments"][number]>((f, t) =>
        admin
          .from("course_assignments")
          .select("course_id, user_id, status, completed_at, progress")
          .in("course_id", courseIds)
          .order("id", { ascending: true })
          .range(f, t)
      ).catch(() =>
        // progress column missing in an older database: still report status and dates.
        fetchAll<PathReportInput["assignments"][number]>((f, t) =>
          admin
            .from("course_assignments")
            .select("course_id, user_id, status, completed_at")
            .in("course_id", courseIds)
            .order("id", { ascending: true })
            .range(f, t)
        )
      )
    : [];
  const quizAttempts = quizLessonIds.length
    ? await fetchAll<PathReportInput["quizAttempts"][number]>((f, t) =>
        admin
          .from("quiz_attempts")
          .select("lesson_id, user_id, percentage, passed")
          .in("lesson_id", quizLessonIds)
          .order("id", { ascending: true })
          .range(f, t)
      )
    : [];
  const stepIds = steps.map((s) => s.id);
  const results = await fetchActiveAccuracyResults(admin, stepIds);
  const stepProgress = stepIds.length
    ? await fetchAll<PathReportInput["stepProgress"][number]>((f, t) =>
        admin
          .from("path_step_progress")
          .select("step_id, user_id, signed_off_at, cleared_at")
          .in("step_id", stepIds)
          .order("step_id", { ascending: true })
          .order("user_id", { ascending: true })
          .range(f, t)
      )
    : [];

  return pathList.map((p) => {
    const learners = (learnersByPath.get(p.id) ?? []).filter((l) => keep.has(l.id));
    const courses = pathCourses
      .filter((c) => c.path_id === p.id)
      .map((c) => ({ c, ref: Array.isArray(c.courses) ? c.courses[0] : c.courses }))
      .filter((x) => x.ref) // course no longer exists
      .map(({ c, ref }) => {
        const ls = lessonsByCourse.get(c.course_id) ?? [];
        return {
          course_id: c.course_id,
          title: ref!.title,
          position: c.position,
          lessonIds: ls.map((l) => l.id),
          quizzes: ls
            .filter((l) => (l.lesson_type === "quiz" || l.lesson_type === "assessment") && gated.has(l.id))
            .map((l) => ({ lesson_id: l.id, title: l.title })),
        };
      });
    const pathSteps = steps
      .filter((s) => s.path_id === p.id)
      .map((s) => ({
        id: s.id,
        title: s.title,
        kind: s.kind,
        after_course_position: s.after_course_position,
        seq: s.seq,
        pass_mark: s.pass_mark,
      }));
    const ids = new Set(learners.map((l) => l.id));
    const sIds = new Set(pathSteps.map((s) => s.id));
    const cIds = new Set(courses.map((c) => c.course_id));
    const qIds = new Set(courses.flatMap((c) => c.quizzes.map((q) => q.lesson_id)));
    return {
      path: { id: p.id, title: p.title, courses, steps: pathSteps },
      learners: learners.map((l) => ({ id: l.id, name: l.name, email: l.email })),
      assignments: assignments.filter((a) => ids.has(a.user_id) && cIds.has(a.course_id)),
      quizAttempts: quizAttempts.filter((a) => ids.has(a.user_id) && qIds.has(a.lesson_id)),
      results: results.filter((r) => ids.has(r.user_id) && sIds.has(r.step_id)),
      stepProgress: stepProgress.filter((r) => ids.has(r.user_id) && sIds.has(r.step_id)),
    };
  });
}
