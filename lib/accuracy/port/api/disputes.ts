// Shim for the dashboard's lib/api/disputes. Everything goes through the LMS routes.
import { bt, btOr } from "../i18n-bridge";
import { getPortState } from "../port-state";
import type { CheckMeta } from "@/lib/accuracy/compare-data/types";
import type { DisputeComment } from "@/lib/accuracy/disputes/comments";
import { ApiError, apiJson, jsonInit } from "./http";

export type { DisputeComment };

export type DisputeSide = "master" | "analyst";
export type DisputeStatus = "open" | "confirmed" | "denied";
export type DisputeCategory = "player_identification" | "stat_difference" | "timing_comparison";

export const DISPUTE_CATEGORIES: { value: DisputeCategory; label: string }[] = [
  {
    value: "player_identification",
    get label() {
      return bt("shim.cat_player_identification");
    },
  },
  {
    value: "stat_difference",
    get label() {
      return bt("shim.cat_stat_difference");
    },
  },
  {
    value: "timing_comparison",
    get label() {
      return bt("shim.cat_timing_comparison");
    },
  },
];

export function disputeCategoryLabel(category: DisputeCategory | null | undefined): string {
  return DISPUTE_CATEGORIES.find((c) => c.value === category)?.label ?? bt("shim.cat_uncategorised");
}

export interface Dispute {
  id: number;
  created_at: string;
  check_id: number;
  instance_id: string;
  side: DisputeSide;
  stat: string | null;
  player: string | null;
  team: string | null;
  code_time: number | null;
  raised_by: string | null;
  reason: string | null;
  category: DisputeCategory | null;
  status: DisputeStatus;
  resolved_by: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
  deleted_at: string | null;
  deleted_by: string | null;
}

type WireDispute = Dispute & { resolved_master_version?: number | null };

export interface NewDispute {
  checkId: number;
  instanceId: string;
  side: DisputeSide;
  stat?: string | null;
  player?: string | null;
  team?: string | null;
  codeTime?: number | null;
  raisedBy?: string | null;
  reason?: string | null;
  category?: DisputeCategory | null;
}

/** Adds " (master vN)" or " (no master change)" to the resolution text of an accepted dispute. */
export function withMasterOutcome(d: WireDispute): Dispute {
  const { resolved_master_version, ...rest } = d;
  if (d.status !== "confirmed") return rest;
  const suffix =
    resolved_master_version != null
      ? btOr("shim.master_version", `master v${resolved_master_version}`, { version: resolved_master_version })
      : btOr("shim.no_master_change", "no master change");
  const note = (d.resolution_note ?? "").trim();
  return { ...rest, resolution_note: note ? `${note} (${suffix})` : `(${suffix})` };
}

const BASE = "/api/accuracy/disputes";

export async function createDispute(input: NewDispute): Promise<Dispute> {
  const body = await apiJson<{ dispute: WireDispute }>(
    BASE,
    jsonInit("POST", {
      check_no: input.checkId,
      instance_id: input.instanceId,
      side: input.side,
      reason: input.reason ?? undefined,
      category: input.category ?? undefined,
    })
  );
  invalidateAllDisputesCache();
  return withMasterOutcome(body.dispute);
}

/** The disputes of one attempt. Per-check form: no archive cutoff, never the list. */
export async function getDisputesForCheck(checkId: number): Promise<Dispute[]> {
  const body = await apiJson<{ disputes: WireDispute[] }>(`${BASE}?check_no=${encodeURIComponent(String(checkId))}`);
  return body.disputes.map(withMasterOutcome);
}

type ListResponse = {
  disputes: WireDispute[];
  checks: CheckMeta[];
  page: number;
  pageSize: number;
  hasMore: boolean;
};

let cached: Promise<{ disputes: Dispute[]; checks: CheckMeta[] }> | null = null;

export function invalidateAllDisputesCache(): void {
  cached = null;
}

async function fetchAll(): Promise<{ disputes: Dispute[]; checks: CheckMeta[] }> {
  const admin = getPortState().isAdmin;
  const disputes: Dispute[] = [];
  const checks = new Map<number, CheckMeta>();
  for (let page = 1; page < 1000; page++) {
    const qs = new URLSearchParams({ page: String(page), pageSize: "1000" });
    if (admin) qs.set("archived", "1");
    const body = await apiJson<ListResponse>(`${BASE}?${qs}`);
    disputes.push(...body.disputes.map(withMasterOutcome));
    for (const c of body.checks) checks.set(c.id, c);
    if (!body.hasMore) break;
  }
  return { disputes, checks: [...checks.values()] };
}

/** Every dispute the viewer may see, merged across pages. The checks meta is cached with it. */
export function getAllDisputesWithMeta() {
  if (!cached) {
    cached = fetchAll().catch((e) => {
      cached = null;
      throw e;
    });
  }
  return cached;
}

export async function getAllDisputes(): Promise<Dispute[]> {
  return (await getAllDisputesWithMeta()).disputes;
}

export function buildResolvePatch(status: "confirmed" | "denied", resolvedBy: string | null, note?: string | null) {
  return {
    status,
    resolved_by: resolvedBy,
    resolved_at: new Date().toISOString(),
    resolution_note: note?.trim() || null,
  };
}

/**
 * Accept or reject. A 409 already_resolved whose status equals the requested one is success
 * (the master was saved with this dispute linked, then the supervisor pressed Accept).
 */
export async function resolveDispute(
  id: number,
  status: "confirmed" | "denied",
  _resolvedBy: string | null,
  note?: string | null
): Promise<void> {
  try {
    await apiJson(
      `${BASE}/${id}`,
      jsonInit("PATCH", {
        action: "resolve",
        status,
        note: note?.trim() || undefined,
        ...(status === "confirmed" ? { master_change: "none" } : {}),
      })
    );
  } catch (e) {
    if (e instanceof ApiError && e.status === 409 && e.code === "already_resolved" && e.body.status === status) {
      invalidateAllDisputesCache();
      return;
    }
    throw e;
  }
  invalidateAllDisputesCache();
}

export async function resolveDisputeIfOpen(
  id: number,
  status: "confirmed" | "denied",
  resolvedBy: string | null,
  note?: string | null
): Promise<boolean> {
  try {
    await resolveDispute(id, status, resolvedBy, note);
    return true;
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) return false;
    throw e;
  }
}

export async function deleteDispute(id: number, _deletedBy?: string | null): Promise<void> {
  await apiJson(`${BASE}/${id}`, jsonInit("PATCH", { action: "delete" }));
  invalidateAllDisputesCache();
}

export async function restoreDispute(id: number): Promise<void> {
  await apiJson(`${BASE}/${id}`, jsonInit("PATCH", { action: "restore" }));
  invalidateAllDisputesCache();
}

export function disputeKeySet(disputes: Dispute[]): Set<string> {
  return new Set(disputes.map((d) => `${d.instance_id}|${d.side}`));
}

export function disputeKey(instanceId: string, side: DisputeSide): string {
  return `${instanceId}|${side}`;
}

export async function getDisputeComments(disputeId: number): Promise<DisputeComment[]> {
  const body = await apiJson<{ comments: DisputeComment[] }>(`${BASE}/${disputeId}/comments`);
  return body.comments;
}

export async function addDisputeComment(disputeId: number, text: string): Promise<DisputeComment> {
  const body = await apiJson<{ comment: DisputeComment }>(`${BASE}/${disputeId}/comments`, jsonInit("POST", { body: text }));
  return body.comment;
}
