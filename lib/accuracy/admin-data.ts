// Server-only loaders for the admin accuracy pages. Callers pass a service-role
// client and have already checked the admin role (the /admin layout does).
// Learner and master JSON are never selected here.
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCoderIds } from "./coder-ids";
import { fixtureUidFromFileName, fixtureUidFromSlug } from "./coder-api/file-name";
import { whenLive } from "./live-results";
import {
  evaluateStep,
  type StepEvaluation,
  type StepProgress,
  type StepResult,
} from "./evaluate-step";

export type AdminStep = {
  id: string;
  path_id: string;
  item_id: string;
  kind: "specific_stats" | "golden_accuracy" | "practice";
  title: string;
  sport_id: string | null;
  round_id: string | null;
  category_id: string | null;
  after_course_position: number;
  seq: number;
  pass_mark: number | null;
  sportName: string | null;
  roundName: string | null;
  categoryName: string | null;
  hasMaster: boolean;
};

export const KIND_LABEL: Record<AdminStep["kind"], string> = {
  specific_stats: "Specific stats",
  golden_accuracy: "Golden accuracy",
  practice: "Practice game",
};

export function stepLabel(s: Pick<AdminStep, "title" | "roundName" | "categoryName">): string {
  const where = [s.roundName, s.categoryName].filter(Boolean).join(" / ");
  return where ? `${s.title} (${where})` : s.title;
}

type ItemRow = {
  id: string;
  kind: AdminStep["kind"];
  title: string;
  sport_id?: string | null;
  round_id: string | null;
  category_id: string | null;
  video_url?: string | null;
  match_slug?: string | null;
  fixture_uid?: number | null;
};

async function loadNames(
  admin: SupabaseClient,
  roundIds: string[],
  catIds: string[],
  sportIds: string[]
): Promise<{
  roundName: Map<string, string>;
  catName: Map<string, string>;
  sportName: Map<string, string>;
}> {
  const [{ data: rounds }, { data: cats }, { data: sports }] = await Promise.all([
    roundIds.length
      ? admin.from("accuracy_rounds").select("id, name").in("id", roundIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    catIds.length
      ? admin.from("accuracy_stat_categories").select("id, name").in("id", catIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    sportIds.length
      ? admin.from("accuracy_sports").select("id, name").in("id", sportIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ]);
  return {
    roundName: new Map((rounds ?? []).map((r) => [r.id, r.name])),
    catName: new Map((cats ?? []).map((c) => [c.id, c.name])),
    sportName: new Map((sports ?? []).map((s) => [s.id, s.name])),
  };
}

function one<T>(v: T | T[] | null | undefined): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
}

export async function loadPathSteps(
  admin: SupabaseClient,
  pathIds: string[]
): Promise<AdminStep[]> {
  if (pathIds.length === 0) return [];
  const { data: steps } = await admin
    .from("path_accuracy_steps")
    .select(
      "id, path_id, item_id, after_course_position, seq, pass_mark, accuracy_items ( id, kind, title, sport_id, round_id, category_id )"
    )
    .in("path_id", pathIds)
    .order("after_course_position", { ascending: true })
    .order("seq", { ascending: true });
  const list = (steps ?? [])
    .map((s) => ({ s, item: one(s.accuracy_items as ItemRow | ItemRow[] | null) }))
    .filter((x): x is { s: (typeof x)["s"]; item: ItemRow } => x.item !== null);
  if (list.length === 0) return [];
  const roundIds = [...new Set(list.map((x) => x.item.round_id).filter(Boolean))] as string[];
  const catIds = [...new Set(list.map((x) => x.item.category_id).filter(Boolean))] as string[];
  const sportIds = [...new Set(list.map((x) => x.item.sport_id).filter(Boolean))] as string[];
  const [{ roundName, catName, sportName }, { data: masters }] = await Promise.all([
    loadNames(admin, roundIds, catIds, sportIds),
    admin
      .from("accuracy_item_masters")
      .select("item_id")
      .in(
        "item_id",
        list.map((x) => x.s.item_id as string)
      ),
  ]);
  const hasMaster = new Set((masters ?? []).map((m) => m.item_id as string));
  return list.map(({ s, item }) => ({
    id: s.id as string,
    path_id: s.path_id as string,
    item_id: s.item_id as string,
    kind: item.kind,
    title: item.title,
    sport_id: item.sport_id ?? null,
    round_id: item.round_id,
    category_id: item.category_id,
    after_course_position: s.after_course_position as number,
    seq: s.seq as number,
    pass_mark: (s.pass_mark as number | null) ?? null,
    sportName: item.sport_id ? (sportName.get(item.sport_id) ?? null) : null,
    roundName: item.round_id ? (roundName.get(item.round_id) ?? null) : null,
    categoryName: item.category_id ? (catName.get(item.category_id) ?? null) : null,
    hasMaster: hasMaster.has(s.item_id as string),
  }));
}

export type AdminItem = {
  id: string;
  kind: AdminStep["kind"];
  title: string;
  sport_id: string | null;
  round_id: string | null;
  category_id: string | null;
  video_url: string | null;
  match_slug: string | null;
  /** Coder fixture ID: the column (migration 014), else the master file name, else the last number of the match slug. */
  fixture_uid: number | null;
  sportName: string | null;
  roundName: string | null;
  categoryName: string | null;
  hasMaster: boolean;
  masterFileName: string | null;
  masterUploadedAt: string | null;
  usedInPaths: number;
  created_at: string;
};

/** The accuracy library. Master JSON is never selected, only its file name. */
export async function loadItems(admin: SupabaseClient): Promise<AdminItem[]> {
  const cols = "id, kind, title, sport_id, round_id, category_id, video_url, created_at";
  const withFixture = await admin
    .from("accuracy_items")
    .select(`${cols}, match_slug, fixture_uid`)
    .order("created_at", { ascending: false });
  // fixture_uid does not exist until migration 014 has been run, match_slug until 012.
  const withSlug = withFixture.error
    ? await admin.from("accuracy_items").select(`${cols}, match_slug`).order("created_at", { ascending: false })
    : withFixture;
  const { data: items } = withSlug.error
    ? await admin.from("accuracy_items").select(cols).order("created_at", { ascending: false })
    : withSlug;
  const list = (items ?? []) as (ItemRow & { created_at: string })[];
  if (list.length === 0) return [];
  const roundIds = [...new Set(list.map((i) => i.round_id).filter(Boolean))] as string[];
  const catIds = [...new Set(list.map((i) => i.category_id).filter(Boolean))] as string[];
  const sportIds = [...new Set(list.map((i) => i.sport_id).filter(Boolean))] as string[];
  const [{ roundName, catName, sportName }, { data: masters }, { data: steps }] = await Promise.all([
    loadNames(admin, roundIds, catIds, sportIds),
    admin.from("accuracy_item_masters").select("item_id, file_name, uploaded_at"),
    admin.from("path_accuracy_steps").select("item_id, path_id"),
  ]);
  const masterBy = new Map((masters ?? []).map((m) => [m.item_id as string, m]));
  const paths = new Map<string, Set<string>>();
  for (const s of steps ?? []) {
    const set = paths.get(s.item_id as string) ?? new Set<string>();
    set.add(s.path_id as string);
    paths.set(s.item_id as string, set);
  }
  return list.map((i) => {
    const m = masterBy.get(i.id);
    return {
      id: i.id,
      kind: i.kind,
      title: i.title,
      sport_id: i.sport_id ?? null,
      round_id: i.round_id,
      category_id: i.category_id,
      video_url: i.video_url ?? null,
      match_slug: i.match_slug ?? null,
      fixture_uid:
        i.fixture_uid ?? fixtureUidFromFileName(m ? (m.file_name as string) : null) ?? fixtureUidFromSlug(i.match_slug),
      sportName: i.sport_id ? (sportName.get(i.sport_id) ?? null) : null,
      roundName: i.round_id ? (roundName.get(i.round_id) ?? null) : null,
      categoryName: i.category_id ? (catName.get(i.category_id) ?? null) : null,
      hasMaster: !!m,
      masterFileName: m ? (m.file_name as string) : null,
      masterUploadedAt: m ? (m.uploaded_at as string) : null,
      usedInPaths: paths.get(i.id)?.size ?? 0,
      created_at: i.created_at,
    };
  });
}
export type PathLearner = { id: string; name: string; email: string; codingUserId?: string | null };

/** Learners assigned to each path, with display names. */
export async function loadPathLearners(
  admin: SupabaseClient,
  pathIds: string[]
): Promise<Map<string, PathLearner[]>> {
  const out = new Map<string, PathLearner[]>();
  if (pathIds.length === 0) return out;
  const { data: assigned } = await admin
    .from("learning_path_assignments")
    .select("path_id, user_id")
    .in("path_id", pathIds);
  const ids = [...new Set((assigned ?? []).map((a) => a.user_id as string))];
  if (ids.length === 0) return out;
  const [{ data: profiles }, { data: authList }] = await Promise.all([
    admin.from("profiles").select("id, full_name").in("id", ids),
    admin.auth.admin.listUsers({ perPage: 1000 }),
  ]);
  const names = new Map((profiles ?? []).map((p) => [p.id as string, p.full_name as string | null]));
  const emails = new Map((authList?.users ?? []).map((u) => [u.id, u.email ?? ""]));
  const coderIds = await loadCoderIds(admin, ids);
  for (const a of assigned ?? []) {
    const id = a.user_id as string;
    const email = emails.get(id) ?? "";
    const learner = { id, name: names.get(id) || email || id, email, codingUserId: coderIds.get(id) ?? null };
    const list = out.get(a.path_id as string) ?? [];
    list.push(learner);
    out.set(a.path_id as string, list);
  }
  for (const list of out.values()) list.sort((x, y) => x.name.localeCompare(y.name));
  return out;
}

/** Evaluation per `${stepId}:${userId}` for the given steps and learners. */
export async function loadEvaluations(
  admin: SupabaseClient,
  steps: AdminStep[],
  userIds: string[]
): Promise<Map<string, StepEvaluation>> {
  const out = new Map<string, StepEvaluation>();
  if (steps.length === 0 || userIds.length === 0) return out;
  const stepIds = steps.map((s) => s.id);
  const [{ data: results }, { data: progress }] = await Promise.all([
    // A deleted check does not count toward progress (see live-results.ts).
    whenLive((live) => {
      const q = admin
        .from("accuracy_results")
        .select("id, check_no, step_id, user_id, created_at, accuracy")
        .in("step_id", stepIds)
        .in("user_id", userIds);
      return live ? q.is("deleted_at", null) : q;
    }),
    admin
      .from("path_step_progress")
      .select("step_id, user_id, signed_off_at, cleared_at")
      .in("step_id", stepIds)
      .in("user_id", userIds),
  ]);
  const byKey = new Map<string, StepResult[]>();
  for (const r of results ?? []) {
    const key = `${r.step_id}:${r.user_id}`;
    const list = byKey.get(key) ?? [];
    list.push({ id: r.id, created_at: r.created_at, accuracy: r.accuracy, check_no: r.check_no ?? null });
    byKey.set(key, list);
  }
  const progByKey = new Map<string, StepProgress>();
  for (const p of progress ?? []) {
    progByKey.set(`${p.step_id}:${p.user_id}`, {
      signed_off_at: p.signed_off_at,
      cleared_at: p.cleared_at,
    });
  }
  for (const s of steps) {
    for (const u of userIds) {
      const key = `${s.id}:${u}`;
      const attempts = byKey.get(key) ?? [];
      const ev = evaluateStep(attempts, progByKey.get(key) ?? null, s.pass_mark);
      // Public check numbers, newest attempt first, for the "open comparison" links.
      const checkNos = [...attempts]
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
        .map((a) => a.check_no)
        .filter((n): n is number => typeof n === "number");
      out.set(key, { ...ev, checkNos });
    }
  }
  return out;
}

export function pct(fraction: number | null | undefined): string {
  return typeof fraction === "number" ? `${(fraction * 100).toFixed(1)}%` : "-";
}
