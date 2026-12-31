import { createAdminClient } from "@/lib/supabase/admin";

// A learner's path courses are only reachable (dashboard, course page) through
// a course_assignments row, and assigning a path copies those rows once. So
// when a path's course list changes, every learner already on the path needs
// rows for the courses they are missing. Existing rows (status, progress,
// attempts) are never touched, and nothing is deleted.

type Admin = ReturnType<typeof createAdminClient>;

const CHUNK = 200;

const chunks = <T,>(list: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};

/** The (user, course) pairs that have no assignment row yet. Pure. */
export function missingPairs(
  userIds: string[],
  courseIds: string[],
  existing: { user_id: string; course_id: string }[]
): { user_id: string; course_id: string }[] {
  const have = new Set(existing.map((e) => `${e.user_id}|${e.course_id}`));
  const out: { user_id: string; course_id: string }[] = [];
  for (const u of new Set(userIds)) {
    for (const c of new Set(courseIds)) {
      if (!have.has(`${u}|${c}`)) out.push({ user_id: u, course_id: c });
    }
  }
  return out;
}


/**
 * Inserts a not_started course_assignments row for each (user, course) pair in
 * the given path/user scope that has none. Existing rows are never changed.
 * Completed status and learning_path_assignments.completed_at are left as they
 * are (path completion is derived from course statuses).
 */
async function insertMissing(
  admin: Admin,
  pathCourses: { path_id: string; course_id: string }[],
  pathUsers: { path_id: string; user_id: string }[]
): Promise<{ error: string | null; created: Map<string, string[]> }> {
  const created = new Map<string, string[]>();
  const coursesByPath = new Map<string, Set<string>>();
  for (const r of pathCourses) {
    if (!coursesByPath.has(r.path_id)) coursesByPath.set(r.path_id, new Set());
    coursesByPath.get(r.path_id)!.add(r.course_id);
  }
  // user -> every course any of their paths contains
  const wanted = new Map<string, Set<string>>();
  for (const { path_id, user_id } of pathUsers) {
    const cs = coursesByPath.get(path_id);
    if (!cs) continue;
    if (!wanted.has(user_id)) wanted.set(user_id, new Set());
    for (const c of cs) wanted.get(user_id)!.add(c);
  }
  // course_assignments.user_id references profiles, so skip learners without a profile.
  const withProfile = new Set<string>();
  for (const part of chunks([...wanted.keys()], CHUNK)) {
    const { data, error } = await admin.from("profiles").select("id").in("id", part);
    if (error) return { error: error.message, created: new Map() };
    for (const r of data ?? []) withProfile.add(r.id as string);
  }
  const userIds = [...wanted.keys()].filter((u) => withProfile.has(u));
  const courseIds = [...new Set([...wanted.values()].flatMap((s) => [...s]))];
  if (userIds.length === 0 || courseIds.length === 0) return { error: null, created };
  const toInsert: { course_id: string; user_id: string; status: string }[] = [];
  for (const courseId of courseIds) {
    const users = userIds.filter((u) => wanted.get(u)!.has(courseId));
    for (const part of chunks(users, CHUNK)) {
      const { data, error } = await admin
        .from("course_assignments")
        .select("user_id, course_id")
        .eq("course_id", courseId)
        .in("user_id", part);
      if (error) return { error: error.message, created: new Map() };
      for (const m of missingPairs(part, [courseId], (data ?? []) as { user_id: string; course_id: string }[])) {
        toInsert.push({ ...m, status: "not_started" });
        created.set(m.user_id, [...(created.get(m.user_id) ?? []), m.course_id]);
      }
    }
  }
  for (const part of chunks(toInsert, 500)) {
    const { error } = await admin.from("course_assignments").insert(part);
    if (error) return { error: error.message, created: new Map() };
  }
  return { error: null, created };
}

/** Gives every learner assigned to the path the courses they lack. Safe to repeat. */
export async function syncPathAssignments(admin: Admin, pathId: string) {
  const [{ data: pcs, error: e1 }, { data: las, error: e2 }] = await Promise.all([
    admin.from("learning_path_courses").select("path_id, course_id").eq("path_id", pathId),
    admin.from("learning_path_assignments").select("path_id, user_id").eq("path_id", pathId),
  ]);
  if (e1 || e2) return { error: (e1 ?? e2)!.message, created: new Map<string, string[]>() };
  return insertMissing(admin, pcs ?? [], las ?? []);
}

/**
 * Load-time self-heal for one learner: gives them rows for courses in their
 * assigned paths that they lack (e.g. courses added before the save-time sync
 * existed). Never throws; a failure leaves the page as it was.
 */
export async function syncUserPathAssignments(admin: Admin, userId: string): Promise<void> {
  try {
    const { data: las } = await admin
      .from("learning_path_assignments")
      .select("path_id, user_id")
      .eq("user_id", userId);
    if (!las || las.length === 0) return;
    const { data: pcs } = await admin
      .from("learning_path_courses")
      .select("path_id, course_id")
      .in("path_id", las.map((l) => l.path_id as string));
    await insertMissing(admin, pcs ?? [], las);
  } catch {
    // non-fatal
  }
}
