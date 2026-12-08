// Server loader for the learner's assigned paths. Reads go through the
// learner's own Supabase client (RLS, own rows only); never pass a service
// role client. If the accuracy tables do not exist the queries return no data
// and paths behave as course-only paths.
import type { SupabaseClient } from "@supabase/supabase-js";
import { whenLive } from "./live-results";
import { evaluateLearnerPath, type LearnerPath } from "./learner-paths";

export async function loadLearnerPaths(
  supabase: SupabaseClient,
  userId: string,
  /** course_id -> assignment status, from the learner's course_assignments. */
  statusByCourse: ReadonlyMap<string, string | null>
): Promise<LearnerPath[]> {
  const { data: pathAssignments } = await supabase
    .from("learning_path_assignments")
    .select("path_id")
    .eq("user_id", userId);
  const pathIds = (pathAssignments ?? []).map((p) => p.path_id as string);
  if (pathIds.length === 0) return [];

  const [{ data: pathCourses }, { data: stepsRaw }] = await Promise.all([
    supabase
      .from("learning_path_courses")
      .select("path_id, course_id, position")
      .in("path_id", pathIds)
      .order("position", { ascending: true }),
    supabase
      .from("path_accuracy_steps")
      .select("id, path_id, after_course_position, seq, pass_mark, accuracy_items ( id )")
      .in("path_id", pathIds),
  ]);

  // Same as My Courses: a step whose item is not readable is not shown.
  const steps = (stepsRaw ?? []).flatMap((s) => {
    const item = Array.isArray(s.accuracy_items) ? s.accuracy_items[0] : s.accuracy_items;
    if (!item) return [];
    return [
      {
        id: s.id as string,
        path_id: s.path_id as string,
        after_course_position: s.after_course_position as number,
        seq: s.seq as number,
        pass_mark: (s.pass_mark as number | null) ?? null,
      },
    ];
  });

  const stepIds = steps.map((s) => s.id);
  const [{ data: results }, { data: progress }] =
    stepIds.length > 0
      ? await Promise.all([
          // A deleted check does not count (see live-results.ts).
          whenLive((live) => {
            const q = supabase
              .from("accuracy_results")
              .select("id, step_id, created_at, accuracy")
              .eq("user_id", userId)
              .in("step_id", stepIds);
            return live ? q.is("deleted_at", null) : q;
          }),
          supabase
            .from("path_step_progress")
            .select("step_id, signed_off_at, cleared_at")
            .eq("user_id", userId)
            .in("step_id", stepIds),
        ])
      : [{ data: [] }, { data: [] }];

  return pathIds.map((pathId) =>
    evaluateLearnerPath({
      courses: (pathCourses ?? [])
        .filter((pc) => pc.path_id === pathId)
        .map((pc) => ({
          course_id: pc.course_id as string,
          position: pc.position as number,
          status: statusByCourse.get(pc.course_id as string),
        })),
      steps: steps.filter((s) => s.path_id === pathId),
      results: (results ?? []).map((r) => ({
        id: r.id as string,
        step_id: r.step_id as string,
        created_at: r.created_at as string,
        accuracy: r.accuracy as number,
      })),
      progress: (progress ?? []).map((p) => ({
        step_id: p.step_id as string,
        signed_off_at: (p.signed_off_at as string | null) ?? null,
        cleared_at: (p.cleared_at as string | null) ?? null,
      })),
    })
  );
}
