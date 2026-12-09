// Links an accuracy item to a Coder fixture. The admin types the fixture ID (the FIXTURE column of the
// Coder "Games" list); the old coding-tool slug pd-<competitionId>-<uid> is derived from it through the
// Coder API and never typed. Server code only: it calls the Coder API.
import type { SupabaseClient } from "@supabase/supabase-js";
import { CoderApiError, getFixture } from "./coder-api/client";
import { fixtureUidFromSlug, matchSlugFor } from "./coder-api/file-name";
import type { ItemFields } from "./items";

export type FixtureSummary = {
  uid: number;
  competitionId: number;
  competitionName: string;
  sport: string;
  round: string | null;
  date: string;
  time: string;
  homeTeam: string;
  awayTeam: string;
};

export type LinkResult =
  | { ok: true; fixture: FixtureSummary; match_slug: string }
  | { ok: false; kind: "invalid" | "not_found" | "unavailable"; error: string };

/** Look the fixture up in the Coder API and derive the match slug from its competition. */
export async function linkFixture(uid: number): Promise<LinkResult> {
  try {
    const f = await getFixture(uid);
    if (!Number.isInteger(f.competitionId) || f.competitionId <= 0) {
      return { ok: false, kind: "unavailable", error: "The Coder API fixture has no competition, so the match slug cannot be derived." };
    }
    return {
      ok: true,
      match_slug: matchSlugFor(f.competitionId, uid),
      fixture: {
        uid,
        competitionId: f.competitionId,
        competitionName: f.competitionName,
        sport: f.sport,
        round: f.round ?? null,
        date: f.date,
        time: f.time,
        homeTeam: f.homeTeam,
        awayTeam: f.awayTeam,
      },
    };
  } catch (e) {
    if (e instanceof CoderApiError) {
      if (e.code === "invalid_input" || e.code === "bad_request") return { ok: false, kind: "invalid", error: e.message };
      if (e.code === "not_found") return { ok: false, kind: "not_found", error: `No fixture with ID ${uid} exists in the Coder platform.` };
      return { ok: false, kind: "unavailable", error: e.message };
    }
    return { ok: false, kind: "unavailable", error: "Could not reach the Coder API." };
  }
}

/** True when a database error says the fixture_uid column is missing (migration 014 not run). */
export function isMissingFixtureColumn(error: { message?: string; code?: string } | null | undefined): boolean {
  if (!error) return false;
  return /fixture_uid/i.test(error.message ?? "") || error.code === "42703" || error.code === "PGRST204";
}

export const MIGRATION_014_NOTE =
  "The fixture ID could not be stored because migration 014 has not been run. Run supabase/migrations/014_accuracy_fixture_uid.sql; until then the match slug is used.";

export type ExistingLink = { exists: boolean; fixture_uid: number | null; match_slug: string | null };

/** The item's current link. Works before migration 014 (no fixture_uid column) by reading the slug. */
export async function loadExistingLink(admin: SupabaseClient, id: string): Promise<ExistingLink> {
  const full = await admin.from("accuracy_items").select("id, match_slug, fixture_uid").eq("id", id).maybeSingle();
  const res = full.error ? await admin.from("accuracy_items").select("id, match_slug").eq("id", id).maybeSingle() : full;
  const row = res.data as { match_slug?: string | null; fixture_uid?: number | null } | null;
  if (!row) return { exists: false, fixture_uid: null, match_slug: null };
  const slug = row.match_slug ?? null;
  return { exists: true, fixture_uid: row.fixture_uid ?? fixtureUidFromSlug(slug), match_slug: slug };
}

export type PreparedFixture =
  | { ok: true; fields: ItemFields; warning: string | null; fixture: FixtureSummary | null }
  | { ok: false; status: number; error: string };

/**
 * Turn the validated fixture_uid into the stored fields. The slug is always derived from the API; an
 * admin-supplied match_slug is dropped. Without fixture_uid in the input nothing changes.
 * An unreachable API is not an error: the fixture ID is kept, the slug is left for later.
 */
export async function prepareFixtureFields(fields: ItemFields, existing: ExistingLink | null): Promise<PreparedFixture> {
  const next: ItemFields = { ...fields };
  delete next.match_slug;
  if (!("fixture_uid" in next)) return { ok: true, fields: next, warning: null, fixture: null };
  const uid = next.fixture_uid;
  if (uid == null) {
    if (existing?.match_slug) next.match_slug = null;
    return { ok: true, fields: next, warning: null, fixture: null };
  }
  const link = await linkFixture(uid);
  if (link.ok) {
    next.match_slug = link.match_slug;
    return { ok: true, fields: next, warning: null, fixture: link.fixture };
  }
  if (link.kind === "invalid") return { ok: false, status: 400, error: link.error };
  if (link.kind === "not_found") return { ok: false, status: 422, error: link.error };
  // Unavailable: keep the old slug only when it belongs to the same fixture.
  if (existing?.fixture_uid !== uid && existing?.match_slug) next.match_slug = null;
  return {
    ok: true,
    fields: next,
    fixture: null,
    warning: `The fixture ID was saved but could not be checked: ${link.error} The match slug will be derived the next time it is needed.`,
  };
}

/**
 * The match slug of an item. When it is missing but the fixture ID is known (saved while the API was
 * unreachable), derive it now and store it.
 */
export async function resolveMatchSlug(admin: SupabaseClient, itemId: string): Promise<string | null> {
  const cur = await loadExistingLink(admin, itemId);
  if (cur.match_slug) return cur.match_slug;
  if (cur.fixture_uid == null) return null;
  const link = await linkFixture(cur.fixture_uid);
  if (!link.ok) return null;
  await admin.from("accuracy_items").update({ match_slug: link.match_slug, updated_at: new Date().toISOString() }).eq("id", itemId);
  return link.match_slug;
}
