// Loaders for the disputes list and the per-check dispute list.
// Reads use the session client, so RLS decides what a learner sees. The archive rule is applied
// in SQL before paging, so pageSize + 1 rows, hasMore and the page content refer to one filtered set.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Viewer } from "../auth";
import type { CheckMeta } from "../compare-data/types";
import { payloadCategory, payloadSport } from "../compare-data/payload-map";
import { displayNameMap } from "../display-name";
import { whenLive } from "../live-results";
import { archiveCutoffIso } from "./archive-cutoff";
import { DISPUTE_COLUMNS, toDisputeDto, type DisputeDto, type DisputeRow } from "./dispute-dto";

export const MAX_PAGE_SIZE = 1000;
export const PER_CHECK_CAP = 500;

export type DisputesPage = {
  disputes: DisputeDto[];
  checks: CheckMeta[];
  page: number;
  pageSize: number;
  hasMore: boolean;
};

type MetaResult = {
  id: string;
  check_no: number;
  user_id: string;
  step_id: string;
  created_at: string;
  master_file_name: string | null;
  learner_file_name: string | null;
  tolerance: number | null;
  accuracy: number;
  master_total: number;
  analyst_total: number;
  exact: number;
  wrong_stat: number;
  wrong_player: number;
  wrong_team: number;
  missed: number;
  extra: number;
  avg_time_drift: number | null;
  category_breakdown: CheckMeta["category_breakdown"];
  team_breakdown: CheckMeta["team_breakdown"];
  sport_id: string | null;
};

const META_COLUMNS =
  "id, check_no, user_id, step_id, created_at, master_file_name, learner_file_name, tolerance, accuracy, master_total, analyst_total, exact, wrong_stat, wrong_player, wrong_team, missed, extra, avg_time_drift, category_breakdown, team_breakdown, sport_id";

/** Pure. One meta entry per attempt, with the sport and category mapped for the copied pages. */
export function buildChecksMeta(
  results: MetaResult[],
  items: Map<string, { kind: string; title: string; video_url: string | null; sport_id: string | null }>,
  stepItem: Map<string, string>,
  sportKeyById: Map<string, string>,
  names: Map<string, string>
): CheckMeta[] {
  return results.map((r) => {
    const item = items.get(stepItem.get(r.step_id) ?? "");
    const sportId = r.sport_id ?? item?.sport_id ?? null;
    return {
      id: r.check_no,
      check_no: r.check_no,
      created_at: r.created_at,
      analyst_name: names.get(r.user_id) ?? "",
      master_analyst_name: null,
      match_label: item?.title ?? null,
      file_name_master: r.master_file_name,
      file_name_analyst: r.learner_file_name,
      tolerance: r.tolerance,
      accuracy: r.accuracy,
      master_total: r.master_total,
      analyst_total: r.analyst_total,
      exact: r.exact,
      wrong_stat: r.wrong_stat,
      wrong_player: r.wrong_player,
      wrong_team: r.wrong_team,
      missed: r.missed,
      extra: r.extra,
      avg_time_drift: r.avg_time_drift ?? 0,
      category_breakdown: r.category_breakdown,
      team_breakdown: r.team_breakdown,
      video_url: item?.video_url ?? null,
      sport: payloadSport(sportId ? sportKeyById.get(sportId) : null),
      category: payloadCategory(item?.kind),
      player_accuracy: null,
      deleted_at: null,
      deleted_by: null,
    };
  });
}

async function loadChecksMeta(admin: SupabaseClient, resultIds: string[]): Promise<{ metas: CheckMeta[]; checkNoById: Map<string, number> }> {
  const checkNoById = new Map<string, number>();
  if (resultIds.length === 0) return { metas: [], checkNoById };
  const { data } = await admin.from("accuracy_results").select(META_COLUMNS).in("id", resultIds);
  const results = (data ?? []) as unknown as MetaResult[];
  for (const r of results) checkNoById.set(r.id, r.check_no);
  const stepIds = [...new Set(results.map((r) => r.step_id))];
  const { data: steps } = stepIds.length
    ? await admin.from("path_accuracy_steps").select("id, item_id").in("id", stepIds)
    : { data: [] };
  const stepItem = new Map(((steps ?? []) as { id: string; item_id: string }[]).map((s) => [s.id, s.item_id]));
  const itemIds = [...new Set(stepItem.values())];
  const { data: itemRows } = itemIds.length
    ? await admin.from("accuracy_items").select("id, kind, title, video_url, sport_id").in("id", itemIds)
    : { data: [] };
  const items = new Map(
    ((itemRows ?? []) as { id: string; kind: string; title: string; video_url: string | null; sport_id: string | null }[]).map((i) => [i.id, i])
  );
  const sportIds = [
    ...new Set([...results.map((r) => r.sport_id), ...[...items.values()].map((i) => i.sport_id)].filter(Boolean)),
  ] as string[];
  const { data: sports } = sportIds.length
    ? await admin.from("accuracy_sports").select("id, key").in("id", sportIds)
    : { data: [] };
  const sportKeyById = new Map(((sports ?? []) as { id: string; key: string }[]).map((s) => [s.id, s.key]));
  const names = await displayNameMap(admin, [...new Set(results.map((r) => r.user_id))]);
  return { metas: buildChecksMeta(results, items, stepItem, sportKeyById, names), checkNoById };
}

export async function loadDisputes(opts: {
  session: SupabaseClient;
  admin: SupabaseClient;
  viewer: Pick<Viewer, "isAdmin">;
  archived?: boolean;
  page?: number;
  pageSize?: number;
  now?: Date;
}): Promise<{ ok: true; body: DisputesPage } | { ok: false; error: string }> {
  const page = Math.max(1, Math.floor(opts.page ?? 1));
  const pageSize = Math.min(Math.max(Math.floor(opts.pageSize ?? MAX_PAGE_SIZE), 1), MAX_PAGE_SIZE);
  // Only admins may ask for archived rows.
  const includeArchived = opts.viewer.isAdmin && opts.archived === true;
  let q = opts.session.from("accuracy_disputes").select(DISPUTE_COLUMNS).is("deleted_at", null);
  if (!includeArchived) q = q.gte("created_at", archiveCutoffIso(opts.now ?? new Date()));
  const from = (page - 1) * pageSize;
  const { data, error } = await q
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + pageSize);
  if (error) {
    console.error("load disputes failed", error);
    return { ok: false, error: "Could not load disputes" };
  }
  let rows = (data ?? []) as unknown as DisputeRow[];
  if (!opts.viewer.isAdmin && rows.length > 0) {
    // A learner does not see disputes on a check an admin deleted.
    const ids = [...new Set(rows.map((d) => d.result_id))];
    const { data: live } = await whenLive((on) => {
      const q = opts.admin.from("accuracy_results").select("id").in("id", ids);
      return on ? q.is("deleted_at", null) : q;
    });
    const liveIds = new Set(((live ?? []) as { id: string }[]).map((r) => r.id));
    rows = rows.filter((d) => liveIds.has(d.result_id));
  }
  const hasMore = rows.length > pageSize;
  const pageRows = rows.slice(0, pageSize);
  const { metas, checkNoById } = await loadChecksMeta(opts.admin, [...new Set(pageRows.map((d) => d.result_id))]);
  return {
    ok: true,
    body: {
      disputes: pageRows.map((d) => toDisputeDto(d, checkNoById.get(d.result_id) ?? 0)),
      checks: metas,
      page,
      pageSize,
      hasMore,
    },
  };
}

/** Disputes of one attempt. No archive cutoff for any viewer; RLS still decides visibility. */
export async function loadDisputesForCheck(opts: {
  session: SupabaseClient;
  checkNo: number;
  /** Admins can still read the disputes of a deleted check; everyone else gets none. */
  isAdmin?: boolean;
}): Promise<{ ok: true; disputes: DisputeDto[] } | { ok: false; error: string }> {
  const { data: result, error: rErr } = await whenLive((live) => {
    const q = opts.session.from("accuracy_results").select("id").eq("check_no", opts.checkNo);
    return (live && !opts.isAdmin ? q.is("deleted_at", null) : q).maybeSingle();
  });
  if (rErr) {
    console.error("load disputes for check failed", rErr);
    return { ok: false, error: "Could not load disputes" };
  }
  if (!result) return { ok: true, disputes: [] };
  const { data, error } = await opts.session
    .from("accuracy_disputes")
    .select(DISPUTE_COLUMNS)
    .eq("result_id", (result as { id: string }).id)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(PER_CHECK_CAP);
  if (error) {
    console.error("load disputes for check failed", error);
    return { ok: false, error: "Could not load disputes" };
  }
  return {
    ok: true,
    disputes: ((data ?? []) as unknown as DisputeRow[]).map((d) => toDisputeDto(d, opts.checkNo)),
  };
}
