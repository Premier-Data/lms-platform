import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

async function isAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { data: roles } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id);
  return roles?.some((r) => r.role === "admin" || r.role === "super_admin") ?? false;
}

// Reads every row, 1000 at a time.
async function all<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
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

type CourseRef = { id: string; title: string };

// GET /api/admin/activity/paths: per learning path, its courses in order, allocated learners
// and each learner's course status/completion date. Always all-time.
export async function GET() {
  if (!(await isAdmin())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const admin = createAdminClient();
  try {
    const { data: paths, error: pErr } = await admin
      .from("learning_paths")
      .select("id, title, created_at")
      .order("created_at", { ascending: false });
    if (pErr) throw new Error(pErr.message);

    const pathCourses = await all<{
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
    const pathAssignments = await all<{ path_id: string; user_id: string }>((f, t) =>
      admin
        .from("learning_path_assignments")
        .select("path_id, user_id")
        .order("path_id", { ascending: true })
        .order("user_id", { ascending: true })
        .range(f, t)
    );
    const courseIds = [...new Set(pathCourses.map((c) => c.course_id))];
    const assignments = courseIds.length
      ? await all<{
          id: string;
          course_id: string;
          user_id: string;
          status: string;
          completed_at: string | null;
        }>((f, t) =>
          admin
            .from("course_assignments")
            .select("id, course_id, user_id, status, completed_at")
            .in("course_id", courseIds)
            .order("id", { ascending: true })
            .range(f, t)
        )
      : [];

    const cells: Record<string, { status: string; completed_at: string | null }> = {};
    for (const a of assignments) {
      cells[`${a.course_id}:${a.user_id}`] = { status: a.status, completed_at: a.completed_at };
    }

    const result = (paths ?? []).map((p) => ({
      id: p.id as string,
      title: p.title as string,
      courses: pathCourses
        .filter((c) => c.path_id === p.id)
        .map((c) => ({ c, ref: Array.isArray(c.courses) ? c.courses[0] : c.courses }))
        .filter((x) => x.ref) // course no longer exists
        .map((x) => ({ course_id: x.c.course_id, title: x.ref!.title })),
      learners: [...new Set(pathAssignments.filter((a) => a.path_id === p.id).map((a) => a.user_id))].map(
        (user_id) => ({ user_id })
      ),
    }));

    // Only send cells that belong to a path's courses and learners.
    const pathCells = result.map((p) => {
      const out: typeof cells = {};
      for (const c of p.courses)
        for (const l of p.learners) {
          const k = `${c.course_id}:${l.user_id}`;
          if (cells[k]) out[k] = cells[k];
        }
      return { ...p, cells: out };
    });

    return NextResponse.json({ paths: pathCells });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to load" }, { status: 500 });
  }
}

// PATCH /api/admin/activity/paths: set or clear a course completion date on an existing allocation.
export async function PATCH(request: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await request.json().catch(() => null);
  const userId = body?.user_id;
  const courseId = body?.course_id;
  const completedAt = body?.completed_at;
  if (typeof userId !== "string" || typeof courseId !== "string") {
    return NextResponse.json({ error: "user_id and course_id are required" }, { status: 400 });
  }
  let when: string | null = null;
  if (completedAt !== null) {
    const ms = typeof completedAt === "string" ? Date.parse(completedAt) : NaN;
    if (Number.isNaN(ms)) return NextResponse.json({ error: "Invalid completed_at" }, { status: 400 });
    // 5 min tolerance for clock skew between browser and server.
    if (ms > Date.now() + 5 * 60 * 1000) return NextResponse.json({ error: "Date can't be in the future" }, { status: 400 });
    when = new Date(ms).toISOString();
  }
  const admin = createAdminClient();
  const { data: row, error: fErr } = await admin
    .from("course_assignments")
    .select("id")
    .eq("user_id", userId)
    .eq("course_id", courseId)
    .maybeSingle();
  if (fErr) return NextResponse.json({ error: fErr.message }, { status: 500 });
  if (!row) return NextResponse.json({ error: "Course is not allocated to this learner" }, { status: 404 });
  const { error } = await admin
    .from("course_assignments")
    .update({ status: when ? "completed" : "in_progress", completed_at: when })
    .eq("id", row.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
