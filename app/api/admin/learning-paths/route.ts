import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { splitEntries } from "@/lib/accuracy/path-assembly";
import { syncPathAssignments } from "@/lib/path-course-sync";

async function verifyAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: roles } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id);
  const isAdmin =
    roles?.some((r) => r.role === "admin" || r.role === "super_admin") ?? false;
  return isAdmin ? user : null;
}

// GET /api/admin/learning-paths — list all paths with courses and assignment counts
export async function GET() {
  const user = await verifyAdmin();
  if (!user) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const admin = createAdminClient();

  const { data: paths } = await admin
    .from("learning_paths")
    .select("*")
    .order("created_at", { ascending: false });

  const { data: pathCourses } = await admin
    .from("learning_path_courses")
    .select("id, path_id, course_id, position, courses ( id, title, status )")
    .order("position", { ascending: true });

  const { data: assignments } = await admin
    .from("learning_path_assignments")
    .select("id, path_id, user_id, assigned_at, completed_at");

  // Accuracy steps (library items placed in a path). If migration 007 has not
  // been run yet these queries return an error and null data, which is treated
  // as "no accuracy steps".
  const { data: steps } = await admin
    .from("path_accuracy_steps")
    .select(
      "id, path_id, item_id, after_course_position, seq, pass_mark, accuracy_items ( kind, title, round_id, category_id )"
    )
    .order("after_course_position", { ascending: true })
    .order("seq", { ascending: true });
  // Which items have a master JSON (ids only, never the JSON itself).
  const { data: masters } = await admin
    .from("accuracy_item_masters")
    .select("item_id");
  const masterIds = new Set((masters ?? []).map((m) => m.item_id));
  const { data: rounds } = await admin.from("accuracy_rounds").select("id, name");
  const { data: categories } = await admin
    .from("accuracy_stat_categories")
    .select("id, name");
  const roundName = new Map((rounds ?? []).map((r) => [r.id, r.name]));
  const categoryName = new Map((categories ?? []).map((c) => [c.id, c.name]));
  // Enrich paths
  const enriched = (paths ?? []).map((p) => ({
    ...p,
    courses: (pathCourses ?? [])
      .filter((pc) => pc.path_id === p.id)
      .sort((a, b) => a.position - b.position),
    accuracy_steps: (steps ?? [])
      .filter((s) => s.path_id === p.id)
      .flatMap((s) => {
        const item = Array.isArray(s.accuracy_items)
          ? s.accuracy_items[0]
          : s.accuracy_items;
        if (!item) return [];
        return [
          {
            id: s.id,
            item_id: s.item_id,
            kind: item.kind,
            title: item.title,
            round_name: item.round_id ? roundName.get(item.round_id) ?? null : null,
            category_name: item.category_id
              ? categoryName.get(item.category_id) ?? null
              : null,
            has_master: masterIds.has(s.item_id),
            after_course_position: s.after_course_position,
            seq: s.seq,
            pass_mark: s.pass_mark,
          },
        ];
      }),    assignment_count: (assignments ?? []).filter((a) => a.path_id === p.id)
      .length,
  }));

  return NextResponse.json({ paths: enriched });
}

type AdminClient = ReturnType<typeof createAdminClient>;

// Validates `entries` (courses and accuracy items in display order) and checks
// every item exists. Nothing is written.
async function prepareEntries(admin: AdminClient, entries: unknown) {
  const split = splitEntries(entries);
  if (!split.ok) return { error: split.error } as const;
  const itemIds = split.steps.map((s) => s.item_id);
  if (itemIds.length > 0) {
    const { data: found } = await admin
      .from("accuracy_items")
      .select("id")
      .in("id", itemIds);
    if ((found ?? []).length !== itemIds.length) {
      return { error: "One or more accuracy items no longer exist" } as const;
    }
  }
  return { split } as const;
}

// Steps that would be removed and already have graded results. Empty when the
// removal is safe.
async function gradedRemovals(
  admin: AdminClient,
  pathId: string,
  keepItemIds: string[]
) {
  const { data: existing } = await admin
    .from("path_accuracy_steps")
    .select("id, item_id, accuracy_items ( title )")
    .eq("path_id", pathId);
  const removed = (existing ?? []).filter((s) => !keepItemIds.includes(s.item_id));
  if (removed.length === 0) return { removedIds: [] as string[], graded: [] };
  const { data: results } = await admin
    .from("accuracy_results")
    .select("step_id")
    .in(
      "step_id",
      removed.map((s) => s.id)
    );
  const counts = new Map<string, number>();
  for (const r of results ?? []) {
    counts.set(r.step_id, (counts.get(r.step_id) ?? 0) + 1);
  }
  const graded = removed
    .filter((s) => (counts.get(s.id) ?? 0) > 0)
    .map((s) => {
      const item = Array.isArray(s.accuracy_items)
        ? s.accuracy_items[0]
        : s.accuracy_items;
      return {
        item_id: s.item_id,
        title: item?.title ?? "Accuracy item",
        results: counts.get(s.id) ?? 0,
      };
    });
  return { removedIds: removed.map((s) => s.id), graded };
}

async function writeCourses(admin: AdminClient, pathId: string, courseIds: string[]) {
  const del = await admin.from("learning_path_courses").delete().eq("path_id", pathId);
  if (del.error) return del.error.message;
  if (courseIds.length > 0) {
    const rows = courseIds.map((courseId, idx) => ({
      path_id: pathId,
      course_id: courseId,
      position: idx,
    }));
    const ins = await admin.from("learning_path_courses").insert(rows);
    if (ins.error) return ins.error.message;
  }
  return null;
}

async function writeSteps(
  admin: AdminClient,
  pathId: string,
  steps: { item_id: string; after_course_position: number; seq: number }[],
  removedIds: string[]
) {
  if (steps.length > 0) {
    // Upsert keeps the step id for items that stay, so graded results stay.
    const { error } = await admin
      .from("path_accuracy_steps")
      .upsert(
        steps.map((s) => ({ path_id: pathId, ...s })),
        { onConflict: "path_id,item_id" }
      );
    if (error) return error.message;
  }
  if (removedIds.length > 0) {
    const { error } = await admin
      .from("path_accuracy_steps")
      .delete()
      .in("id", removedIds);
    if (error) return error.message;
  }
  return null;
}

// POST /api/admin/learning-paths — create a new path
// Body: { title, description?, entries? } where entries is the ordered list
// [{ type: "course", course_id } | { type: "accuracy", item_id }].
// course_ids is still accepted when entries is absent.
export async function POST(request: Request) {
  const user = await verifyAdmin();
  if (!user) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const { title, description, course_ids, entries } = body;
  if (!title?.trim()) {
    return NextResponse.json(
      { error: "Title is required" },
      { status: 400 }
    );
  }
  const admin = createAdminClient();
  const prepared =
    entries !== undefined ? await prepareEntries(admin, entries) : null;
  if (prepared && "error" in prepared) {
    return NextResponse.json({ error: prepared.error }, { status: 400 });
  }
  const { data: path, error } = await admin
    .from("learning_paths")
    .insert({
      title: title.trim(),
      description: description?.trim() || null,
      created_by: user.id,
    })
    .select()
    .single();
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (prepared) {
    const stepError =
      (await writeCourses(admin, path.id, prepared.split.courseIds)) ??
      (await writeSteps(admin, path.id, prepared.split.steps, []));
    if (stepError) {
      return NextResponse.json({ error: stepError }, { status: 500 });
    }
  } else if (Array.isArray(course_ids) && course_ids.length > 0) {
    const courseError = await writeCourses(admin, path.id, course_ids);
    if (courseError) {
      return NextResponse.json({ error: courseError }, { status: 500 });
    }
  }
  return NextResponse.json({ path });
}

// PUT /api/admin/learning-paths — update a path (title, description, order)
// With entries, courses and accuracy items are replaced in one ordered list.
// Removing an item that already has graded results answers 409 with the list
// until the request is repeated with confirm_remove_results: true.
export async function PUT(request: Request) {
  const user = await verifyAdmin();
  if (!user) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const { id, title, description, course_ids, entries, confirm_remove_results } = body;
  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }
  const admin = createAdminClient();
  let prepared: Awaited<ReturnType<typeof prepareEntries>> | null = null;
  let removedIds: string[] = [];
  if (entries !== undefined) {
    prepared = await prepareEntries(admin, entries);
    if ("error" in prepared) {
      return NextResponse.json({ error: prepared.error }, { status: 400 });
    }
    const removal = await gradedRemovals(
      admin,
      id,
      prepared.split.steps.map((s) => s.item_id)
    );
    if (removal.graded.length > 0 && confirm_remove_results !== true) {
      return NextResponse.json(
        {
          error:
            "Some accuracy items you removed have graded results. Removing them deletes those results.",
          steps: removal.graded,
        },
        { status: 409 }
      );
    }
    removedIds = removal.removedIds;
  }
  // Write order is chosen so a failure can be retried: step upserts are
  // idempotent and run first (a failure leaves the path unchanged), then the
  // course list, then metadata, and removed steps are deleted last.
  let writeError: string | null = null;
  const coursesChanged =
    (prepared !== null && "split" in prepared) || Array.isArray(course_ids);
  if (prepared && "split" in prepared) {
    writeError = await writeSteps(admin, id, prepared.split.steps, []);
    if (!writeError) {
      writeError = await writeCourses(admin, id, prepared.split.courseIds);
    }
  } else if (Array.isArray(course_ids)) {
    // Replace course order if provided
    writeError = await writeCourses(admin, id, course_ids);
  }
  if (!writeError && (title !== undefined || description !== undefined)) {
    const updates: Record<string, unknown> = {};
    if (title !== undefined) updates.title = title.trim();
    if (description !== undefined)
      updates.description = description?.trim() || null;
    const { error } = await admin.from("learning_paths").update(updates).eq("id", id);
    if (error) writeError = error.message;
  }
  if (!writeError && removedIds.length > 0) {
    writeError = await writeSteps(admin, id, [], removedIds);
  }
  if (writeError) {
    return NextResponse.json({ error: writeError }, { status: 500 });
  }

  // Learners already on this path only reach a course through their own
  // course_assignments row, so give them rows for any course they lack.
  // Runs on every course save (idempotent), so a failed attempt is repaired by
  // saving again.
  if (coursesChanged) {
    const sync = await syncPathAssignments(admin, id);
    if (sync.error) {
      return NextResponse.json(
        { error: `Path saved, but updating assigned learners failed: ${sync.error}. Save again to retry.` },
        { status: 500 }
      );
    }
  }

  return NextResponse.json({ success: true });
}
// DELETE /api/admin/learning-paths?id=...
export async function DELETE(request: Request) {
  const user = await verifyAdmin();
  if (!user) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");

  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { error } = await admin.from("learning_paths").delete().eq("id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
