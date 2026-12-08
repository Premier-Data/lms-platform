// One-off bulk backfill of the "Master from SportsCode XML" marker (top-level __lms_xml_window)
// on every existing master. Server only (admin client).
//   planXmlWindowBackfill        dry run: lists what would change, selects only, writes nothing
//   applyXmlWindowBackfillItem   marks ONE check through setXmlWindow, then regrades its attempts
// Nothing here runs by itself; the admin button on the Accuracy page calls the route.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Viewer } from "./auth";
import { hasXmlWindowMarker } from "./compare/grade";
import { setXmlWindow } from "./master-window-handler";
import { withXmlWindow } from "./master-window";
import { regradeBatch, stepIdsOfItem } from "./regrade";
import { isUuid } from "./structure";

export type BackfillState = "unmarked" | "unsupported";
export type BackfillItem = {
  itemId: string;
  title: string;
  detail: string;
  version: number;
  attempts: number;
  state: BackfillState;
};
export type BackfillPlan = {
  totals: { masters: number; alreadyMarked: number; unsupported: number; toMark: number; attemptsToRegrade: number };
  items: BackfillItem[];
};
export type BackfillApplyResult =
  | { itemId: string; title: string; status: "marked"; version: number; regraded: number; failed: number; remaining: number; nextAfterId: string | null }
  | { itemId: string; title: string; status: "skipped"; reason: "already_marked" }
  | { itemId: string; title: string; status: "failed"; error: string };

type Result = { status: number; body: Record<string, unknown> };
type Deps = { admin: SupabaseClient; viewer: Viewer };

const PAGE = 50;

type MasterRow = { item_id: string; version: number; file_name: string; master_json: string };
type ItemRow = { id: string; title: string; sport_id: string | null; round_id: string | null };

async function allMasters(admin: SupabaseClient): Promise<MasterRow[]> {
  const out: MasterRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from("accuracy_item_masters")
      .select("item_id, version, file_name, master_json")
      .order("item_id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as MasterRow[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

async function itemTitle(admin: SupabaseClient, itemId: string): Promise<string> {
  const { data } = await admin.from("accuracy_items").select("title").eq("id", itemId).maybeSingle();
  return (data as { title: string } | null)?.title ?? itemId;
}

/** Dry run. Selects only; never writes. */
export async function planXmlWindowBackfill(admin: SupabaseClient): Promise<BackfillPlan> {
  const masters = await allMasters(admin);
  let alreadyMarked = 0;
  const open: { m: MasterRow; state: BackfillState }[] = [];
  for (const m of masters) {
    if (hasXmlWindowMarker(m.master_json)) {
      alreadyMarked += 1;
      continue;
    }
    // Text that stays unmarked after asking for the marker is not a JSON object.
    open.push({ m, state: hasXmlWindowMarker(withXmlWindow(m.master_json, true)) ? "unmarked" : "unsupported" });
  }
  const itemById = new Map<string, ItemRow>();
  for (let i = 0; i < open.length; i += PAGE) {
    const ids = open.slice(i, i + PAGE).map((o) => o.m.item_id);
    const { data } = await admin.from("accuracy_items").select("id, title, sport_id, round_id").in("id", ids);
    for (const r of (data ?? []) as ItemRow[]) itemById.set(r.id, r);
  }
  const names = async (table: string) => {
    const { data } = await admin.from(table).select("id, name");
    return new Map(((data ?? []) as { id: string; name: string }[]).map((r) => [r.id, r.name]));
  };
  const sports = open.length ? await names("accuracy_sports") : new Map<string, string>();
  const rounds = open.length ? await names("accuracy_rounds") : new Map<string, string>();

  const items: BackfillItem[] = [];
  let attemptsToRegrade = 0;
  let toMark = 0;
  let unsupported = 0;
  for (const { m, state } of open) {
    const it = itemById.get(m.item_id);
    const stepIds = await stepIdsOfItem(admin, m.item_id);
    let attempts = 0;
    if (stepIds.length) {
      const { count } = await admin.from("accuracy_results").select("id", { count: "exact", head: true }).in("step_id", stepIds);
      attempts = count ?? 0;
    }
    if (state === "unmarked") {
      toMark += 1;
      attemptsToRegrade += attempts;
    } else unsupported += 1;
    items.push({
      itemId: m.item_id,
      title: it?.title ?? m.item_id,
      detail: [it?.sport_id ? sports.get(it.sport_id) : null, it?.round_id ? rounds.get(it.round_id) : null].filter(Boolean).join(" / "),
      version: m.version,
      attempts,
      state,
    });
  }
  return { totals: { masters: masters.length, alreadyMarked, unsupported, toMark, attemptsToRegrade }, items };
}

/** Marks one check's master and regrades its attempts (bounded by `budgetMs`). Never throws. */
export async function applyXmlWindowBackfillItem(
  admin: SupabaseClient,
  input: { itemId: string; userId: string; now?: () => number; budgetMs?: number }
): Promise<BackfillApplyResult> {
  const { itemId } = input;
  let title = itemId;
  try {
    title = await itemTitle(admin, itemId);
    const set = await setXmlWindow(admin, { itemId, userId: input.userId, enabled: true });
    if (set.status !== 200) return { itemId, title, status: "failed", error: "error" in set.body ? set.body.error : "Could not mark the master" };
    if (!set.body.changed) return { itemId, title, status: "skipped", reason: "already_marked" };

    const now = input.now ?? Date.now;
    const started = now();
    const budget = input.budgetMs ?? 45_000;
    let regraded = 0;
    let failed = 0;
    let remaining = 0;
    let nextAfterId: string | null = null;
    for (;;) {
      const left = budget - (now() - started);
      if (left <= 0) {
        // Budget spent before this batch: report what is still stale without regrading more.
        break;
      }
      const b = await regradeBatch(admin, itemId, { limit: 25, afterId: nextAfterId, now, budgetMs: left });
      regraded += b.updated;
      failed += b.failed;
      remaining = b.remaining;
      nextAfterId = b.nextAfterId;
      if (b.remaining === 0 || b.updated + b.failed === 0) break;
    }
    if (remaining === 0 && regraded + failed === 0) {
      // Nothing was regraded yet and the loop may not have run: count what is left.
      const b = await regradeBatch(admin, itemId, { limit: 1, afterId: null, now, budgetMs: 0 });
      remaining = b.remaining;
    }
    const { data: m } = await admin.from("accuracy_item_masters").select("version").eq("item_id", itemId).maybeSingle();
    return { itemId, title, status: "marked", version: (m as { version: number } | null)?.version ?? 0, regraded, failed, remaining, nextAfterId };
  } catch (e) {
    return { itemId, title, status: "failed", error: e instanceof Error ? e.message : "Unexpected error" };
  }
}

export async function handleBackfillPlan({ admin, viewer }: Deps): Promise<Result> {
  if (!viewer.isAdmin) return { status: 403, body: { error: "Forbidden" } };
  try {
    return { status: 200, body: await planXmlWindowBackfill(admin) };
  } catch (e) {
    return { status: 500, body: { error: e instanceof Error ? e.message : "Could not read the masters" } };
  }
}

export async function handleBackfillApply({ admin, viewer }: Deps, body: Record<string, unknown>): Promise<Result> {
  if (!viewer.isAdmin) return { status: 403, body: { error: "Forbidden" } };
  if (!isUuid(body.item_id)) return { status: 400, body: { error: "invalid_item_id" } };
  const r = await applyXmlWindowBackfillItem(admin, { itemId: body.item_id, userId: viewer.userId });
  return { status: 200, body: r };
}
