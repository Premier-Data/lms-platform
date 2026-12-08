// Loads everything the comparison page needs for one attempt. The session client reads the
// attempt (RLS decides visibility, so another learner's check number is a 404). The admin client
// then reads what RLS hides from learners: the stored files and master versions.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Viewer } from "../auth";
import { displayNameMap } from "../display-name";
import { whenLive } from "../live-results";
import { isAnchored } from "../master-merge";
import { payloadCategory, payloadSport } from "./payload-map";
import type { CheckPayload, CheckResponse } from "./types";

export const RESULT_COLUMNS =
  "id, check_no, step_id, user_id, created_at, master_file_name, learner_file_name, tolerance, accuracy, master_total, analyst_total, exact, wrong_stat, wrong_player, wrong_team, missed, extra, avg_time_drift, category_breakdown, team_breakdown, stats_compared, sport_id, template_id, master_version_id, graded_with_version";

export type ResultRow = {
  id: string;
  check_no: number;
  step_id: string;
  user_id: string;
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
  category_breakdown: CheckPayload["category_breakdown"];
  team_breakdown: CheckPayload["team_breakdown"];
  stats_compared: string[] | null;
  sport_id: string | null;
  template_id: string | null;
  master_version_id: string | null;
  graded_with_version: number | null;
};

export type ItemInfo = {
  id: string;
  kind: string;
  title: string;
  sport_id: string | null;
  round_id: string | null;
  category_id: string | null;
  video_url: string | null;
};

export type BuildInput = {
  result: ResultRow;
  item: ItemInfo;
  sportKey: string | null;
  sportName: string | null;
  roundName: string | null;
  templateName: string | null;
  masterJson: string;
  masterFileName: string | null;
  gradedVersion: number | null;
  currentVersion: number | null;
  learnerJson: string;
  analystName: string;
  siblings: { count: number; analysts: string[] };
  viewer: Pick<Viewer, "userId" | "isAdmin">;
};

/** Pure: assembles the payload. */
export function buildCheckPayload(i: BuildInput): CheckResponse {
  const r = i.result;
  const statCodes = r.stats_compared ?? [];
  const legacy = r.master_version_id == null;
  const stale = i.viewer.isAdmin && (legacy || r.graded_with_version !== i.currentVersion);
  const check: CheckPayload = {
    id: r.check_no,
    check_no: r.check_no,
    result_id: r.id,
    step_id: r.step_id,
    item_id: i.item.id,
    created_at: r.created_at,
    analyst_name: i.analystName,
    master_analyst_name: null,
    match_label: i.item.title,
    file_name_master: i.masterFileName ?? r.master_file_name,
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
    xml_master: i.masterJson,
    xml_analyst: i.learnerJson,
    video_url: i.item.video_url,
    sport: payloadSport(i.sportKey),
    sport_key: i.sportKey,
    category: payloadCategory(i.item.kind),
    player_accuracy: null,
    deleted_at: null,
    deleted_by: null,
    master_version: i.gradedVersion,
    current_master_version: i.currentVersion,
    stale,
    legacy,
    stored_accuracy: legacy ? r.accuracy : null,
    anchored: isAnchored(i.masterJson) && isAnchored(i.learnerJson),
    siblings: i.viewer.isAdmin ? i.siblings : { count: 1, analysts: [] },
    scope: {
      kind: statCodes.length > 0 ? "specific" : "all",
      templateName: i.templateName,
      statCodes,
    },
    round_name: i.roundName,
    sport_name: i.sportName,
    category_name: i.templateName,
  };
  return { check, viewer: { isOwner: r.user_id === i.viewer.userId, isAdmin: i.viewer.isAdmin } };
}

export type LoadCheckResult =
  | { ok: true; body: CheckResponse }
  | { ok: false; status: 404 | 409 | 500; error: string };

const one = <T>(v: { data: T | null } | null | undefined): T | null => v?.data ?? null;

export async function loadCheck(opts: {
  session: SupabaseClient;
  admin: SupabaseClient;
  viewer: Viewer;
  checkNo: number;
}): Promise<LoadCheckResult> {
  const { session, admin, viewer, checkNo } = opts;
  // A deleted check is hidden from learners (404). Admins still open it from the Deleted checks view.
  const { data: row, error } = await whenLive((live) => {
    const q = session.from("accuracy_results").select(RESULT_COLUMNS).eq("check_no", checkNo);
    return (live && !viewer.isAdmin ? q.is("deleted_at", null) : q).maybeSingle();
  });
  if (error) {
    console.error("load check failed", error);
    return { ok: false, status: 500, error: "Could not load this check" };
  }
  if (!row) return { ok: false, status: 404, error: "Check not found" };
  const result = row as unknown as ResultRow;

  const step = one<{ item_id: string }>(
    await admin.from("path_accuracy_steps").select("item_id").eq("id", result.step_id).maybeSingle()
  );
  if (!step) return { ok: false, status: 409, error: "data_unavailable" };
  const item = one<ItemInfo>(
    await admin
      .from("accuracy_items")
      .select("id, kind, title, sport_id, round_id, category_id, video_url")
      .eq("id", step.item_id)
      .maybeSingle()
  );
  if (!item) return { ok: false, status: 409, error: "data_unavailable" };

  const sportId = result.sport_id ?? item.sport_id;
  const [sport, round, template, file, currentMaster] = await Promise.all([
    sportId ? admin.from("accuracy_sports").select("key, name").eq("id", sportId).maybeSingle() : null,
    item.round_id ? admin.from("accuracy_rounds").select("name").eq("id", item.round_id).maybeSingle() : null,
    result.template_id || item.category_id
      ? admin
          .from("accuracy_stat_categories")
          .select("name")
          .eq("id", result.template_id ?? item.category_id)
          .maybeSingle()
      : null,
    admin.from("accuracy_result_files").select("learner_json").eq("result_id", result.id).maybeSingle(),
    admin.from("accuracy_item_masters").select("version, file_name, master_json").eq("item_id", item.id).maybeSingle(),
  ]);
  const learnerJson = one<{ learner_json: string }>(file)?.learner_json;
  const current = one<{ version: number; file_name: string; master_json: string }>(currentMaster);
  if (!learnerJson || !current) return { ok: false, status: 409, error: "data_unavailable" };

  let masterJson = current.master_json;
  let masterFileName: string | null = current.file_name;
  let gradedVersion: number | null = current.version;
  if (result.master_version_id) {
    const v = one<{ version: number; file_name: string; master_json: string }>(
      await admin
        .from("accuracy_master_versions")
        .select("version, file_name, master_json")
        .eq("id", result.master_version_id)
        .maybeSingle()
    );
    if (!v) return { ok: false, status: 409, error: "data_unavailable" };
    masterJson = v.master_json;
    masterFileName = v.file_name;
    gradedVersion = v.version;
  }

  const names = await displayNameMap(admin, [result.user_id]);

  let siblings = { count: 1, analysts: [] as string[] };
  if (viewer.isAdmin) {
    const { data: steps } = await admin.from("path_accuracy_steps").select("id").eq("item_id", item.id);
    const stepIds = ((steps ?? []) as { id: string }[]).map((s) => s.id);
    if (stepIds.length > 0) {
      const PAGE = 1000;
      const page = (from: number) =>
        admin
          .from("accuracy_results")
          .select("user_id")
          .in("step_id", stepIds)
          .order("id", { ascending: true })
          .range(from, from + PAGE - 1);
      const [{ count: total }, first] = await Promise.all([
        admin.from("accuracy_results").select("id", { count: "exact", head: true }).in("step_id", stepIds),
        page(0),
      ]);
      const userIds = new Set(((first.data ?? []) as { user_id: string }[]).map((x) => x.user_id));
      let last = (first.data ?? []).length;
      for (let p = 1; p < 20 && last === PAGE; p++) {
        const { data: more } = await page(p * PAGE);
        for (const x of (more ?? []) as { user_id: string }[]) userIds.add(x.user_id);
        last = (more ?? []).length;
      }
      const users = [...userIds];
      const nameMap = await displayNameMap(admin, users);
      siblings = {
        count: total ?? (first.data ?? []).length,
        analysts: [...new Set(users.map((u) => nameMap.get(u) ?? ""))].filter(Boolean).sort(),
      };
    }
  }

  return {
    ok: true,
    body: buildCheckPayload({
      result,
      item,
      sportKey: one<{ key: string; name: string }>(sport)?.key ?? null,
      sportName: one<{ key: string; name: string }>(sport)?.name ?? null,
      roundName: one<{ name: string }>(round)?.name ?? null,
      templateName: one<{ name: string }>(template)?.name ?? null,
      masterJson,
      masterFileName,
      gradedVersion,
      currentVersion: current.version,
      learnerJson,
      analystName: names.get(result.user_id) ?? "",
      siblings,
      viewer,
    }),
  };
}
