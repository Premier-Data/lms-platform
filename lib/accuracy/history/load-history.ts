// Attempts for the history page. The session client reads the attempts, so RLS gives a learner
// their own rows and an admin all of them. Names, item details and dispute counts are added with
// the admin client for rows the session client already returned.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Viewer } from "../auth";
import { payloadCategory, payloadSport, type PayloadSport } from "../compare-data/payload-map";
import { displayNameMap } from "../display-name";
import { archiveCutoffIso } from "../disputes/archive-cutoff";

export const HISTORY_MAX_LIMIT = 500;
export const HISTORY_CATEGORIES = ["full_game", "specific_stats", "golden_accuracy"] as const;
export type HistoryCategory = (typeof HISTORY_CATEGORIES)[number];

export type HistoryRow = {
  check_no: number;
  created_at: string;
  accuracy: number;
  master_total: number;
  analyst_total: number;
  exact: number;
  learner_id: string;
  learner_name: string;
  item_id: string;
  item_title: string;
  /** accuracy_items.kind: specific_stats, golden_accuracy or practice. */
  kind: string;
  /** The per-check override, else the category of the item; null when there is none (practice). */
  category: HistoryCategory | null;
  sport: PayloadSport;
  sport_name: string | null;
  round_name: string | null;
  template_name: string | null;
  open_disputes: number;
  deleted_at: string | null;
  deleted_by: string | null;
  /** profiles.location of the learner. Admin viewers only, else null. */
  learner_location: string | null;
  stale: boolean;
};

export type HistoryPage = {
  rows: HistoryRow[];
  total: number;
  limit: number;
  offset: number;
  /** False while migration 013 is not applied: delete, restore and category are unavailable. */
  deleteReady: boolean;
};

type ResultRow = {
  id: string;
  check_no: number;
  step_id: string;
  user_id: string;
  created_at: string;
  accuracy: number;
  master_total: number;
  analyst_total: number;
  exact: number;
  sport_id: string | null;
  template_id: string | null;
  master_version_id: string | null;
  graded_with_version: number | null;
  deleted_at?: string | null;
  deleted_by?: string | null;
  category?: string | null;
};

const BASE_COLUMNS =
  "id, check_no, step_id, user_id, created_at, accuracy, master_total, analyst_total, exact, sport_id, template_id, master_version_id, graded_with_version";
// Columns added by migration 013.
const COLUMNS = `${BASE_COLUMNS}, deleted_at, deleted_by, category`;
const isCategory = (v: unknown): v is HistoryCategory => (HISTORY_CATEGORIES as readonly unknown[]).includes(v);
/** True when Supabase says a migration 013 column does not exist yet. */
function missingColumn(error: { code?: string; message?: string }): boolean {
  return error.code === "42703" || /deleted_at|deleted_by|category/.test(error.message ?? "");
}

export type BuildCtx = {
  names: Map<string, string>;
  stepItem: Map<string, string>;
  items: Map<string, { id: string; kind: string; title: string; sport_id: string | null; round_id: string | null; category_id: string | null }>;
  sports: Map<string, { key: string; name: string }>;
  rounds: Map<string, string>;
  templates: Map<string, string>;
  openByResult: Map<string, number>;
  currentVersion: Map<string, number>;
  locations?: Map<string, string>;
  isAdmin: boolean;
};


/** Pure: rows with names and details. */
export function buildHistory(rows: (ResultRow)[], ctx: BuildCtx): HistoryRow[] {
  return rows.map((r) => {
    const itemId = ctx.stepItem.get(r.step_id) ?? "";
    const item = ctx.items.get(itemId);
    const sport = ctx.sports.get((r.sport_id ?? item?.sport_id) ?? "");
    const current = ctx.currentVersion.get(itemId);
    return {
      check_no: r.check_no,
      created_at: r.created_at,
      accuracy: r.accuracy,
      master_total: r.master_total,
      analyst_total: r.analyst_total,
      exact: r.exact,
      learner_id: r.user_id,
      learner_name: ctx.names.get(r.user_id) ?? "",
      item_id: itemId,
      item_title: item?.title ?? "",
      kind: item?.kind ?? "",
      category: isCategory(r.category) ? r.category : payloadCategory(item?.kind),
      sport: payloadSport(sport?.key),
      sport_name: sport?.name ?? null,
      round_name: item?.round_id ? (ctx.rounds.get(item.round_id) ?? null) : null,
      template_name: ctx.templates.get(r.template_id ?? item?.category_id ?? "") ?? null,
      open_disputes: ctx.openByResult.get(r.id) ?? 0,
      deleted_at: r.deleted_at ?? null,
      deleted_by: r.deleted_by ?? null,
      learner_location: ctx.isAdmin ? (ctx.locations?.get(r.user_id) ?? null) : null,
      stale: ctx.isAdmin && (r.master_version_id == null || (current != null && r.graded_with_version !== current)),
    };
  });
}

export async function loadHistory(opts: {
  session: SupabaseClient;
  admin: SupabaseClient;
  viewer: Pick<Viewer, "isAdmin" | "userId">;
  learnerId?: string | null;
  limit?: number;
  offset?: number;
  /** true lists deleted checks instead of live ones. Admin only. */
  deleted?: boolean;
  now?: Date;
}): Promise<{ ok: true; body: HistoryPage } | { ok: false; error: string }> {
  const { session, admin, viewer } = opts;
  const limit = Math.min(Math.max(Math.floor(opts.limit ?? HISTORY_MAX_LIMIT), 1), HISTORY_MAX_LIMIT);
  const offset = Math.max(Math.floor(opts.offset ?? 0), 0);
  const wantDeleted = opts.deleted === true;
  if (wantDeleted && !viewer.isAdmin) return { ok: false, error: "Forbidden" };
  const run = (cols: string, withDeleteColumns: boolean) => {
    let q = session.from("accuracy_results").select(cols, { count: "exact" });
    if (withDeleteColumns) q = wantDeleted ? q.not("deleted_at", "is", null) : q.is("deleted_at", null);
    if (opts.learnerId && viewer.isAdmin) q = q.eq("user_id", opts.learnerId);
    return q.order("created_at", { ascending: false }).range(offset, offset + limit - 1);
  };
  let deleteReady = true;
  let { data, error, count } = await run(COLUMNS, true);
  if (error && missingColumn(error)) {
    // Migration 013 is not applied yet: list without the new columns.
    deleteReady = false;
    ({ data, error, count } = await run(BASE_COLUMNS, false));
    if (wantDeleted && !error) {
      data = [];
      count = 0;
    }
  }
  if (error) {
    console.error("load history failed", error);
    return { ok: false, error: "Could not load the history" };
  }
  const rows = (data ?? []) as unknown as ResultRow[];
  const stepIds = [...new Set(rows.map((r) => r.step_id))];
  const userIds = [...new Set(rows.map((r) => r.user_id))];
  const resultIds = rows.map((r) => r.id);

  const [{ data: steps }, names, { data: disputes }, { data: profileRows }] = await Promise.all([
    stepIds.length ? admin.from("path_accuracy_steps").select("id, item_id").in("id", stepIds) : { data: [] },
    displayNameMap(admin, userIds),
    resultIds.length
      ? session
          .from("accuracy_disputes")
          .select("result_id")
          .in("result_id", resultIds)
          .eq("status", "open")
          .is("deleted_at", null)
          .gte("created_at", archiveCutoffIso(opts.now ?? new Date()))
      : { data: [] },
    viewer.isAdmin && userIds.length ? admin.from("profiles").select("id, location").in("id", userIds) : { data: [] },
  ]);
  const stepItem = new Map(((steps ?? []) as { id: string; item_id: string }[]).map((s) => [s.id, s.item_id]));
  const itemIds = [...new Set(stepItem.values())];
  const { data: itemRows } = itemIds.length
    ? await admin.from("accuracy_items").select("id, kind, title, sport_id, round_id, category_id").in("id", itemIds)
    : { data: [] };
  const items = new Map(((itemRows ?? []) as BuildCtx["items"] extends Map<string, infer V> ? V[] : never).map((i) => [i.id, i]));
  const sportIds = [...new Set([...rows.map((r) => r.sport_id), ...[...items.values()].map((i) => i.sport_id)].filter(Boolean))] as string[];
  const roundIds = [...new Set([...items.values()].map((i) => i.round_id).filter(Boolean))] as string[];
  const tplIds = [...new Set([...rows.map((r) => r.template_id), ...[...items.values()].map((i) => i.category_id)].filter(Boolean))] as string[];
  const [{ data: sports }, { data: rounds }, { data: tpls }, { data: masters }] = await Promise.all([
    sportIds.length ? admin.from("accuracy_sports").select("id, key, name").in("id", sportIds) : { data: [] },
    roundIds.length ? admin.from("accuracy_rounds").select("id, name").in("id", roundIds) : { data: [] },
    tplIds.length ? admin.from("accuracy_stat_categories").select("id, name").in("id", tplIds) : { data: [] },
    itemIds.length ? admin.from("accuracy_item_masters").select("item_id, version").in("item_id", itemIds) : { data: [] },
  ]);
  const openByResult = new Map<string, number>();
  for (const d of (disputes ?? []) as { result_id: string }[]) {
    openByResult.set(d.result_id, (openByResult.get(d.result_id) ?? 0) + 1);
  }
  return {
    ok: true,
    body: {
      rows: buildHistory(rows, {
        names,
        stepItem,
        items,
        sports: new Map(((sports ?? []) as { id: string; key: string; name: string }[]).map((s) => [s.id, s])),
        rounds: new Map(((rounds ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name])),
        templates: new Map(((tpls ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name])),
        openByResult,
        currentVersion: new Map(((masters ?? []) as { item_id: string; version: number }[]).map((m) => [m.item_id, m.version])),
        locations: new Map(
          ((profileRows ?? []) as { id: string; location: string | null }[]).flatMap((p) => (p.location?.trim() ? [[p.id, p.location.trim()] as [string, string]] : []))
        ),
        isAdmin: viewer.isAdmin,
      }),
      total: count ?? rows.length,
      limit,
      offset,
      deleteReady,
    },
  };
}

