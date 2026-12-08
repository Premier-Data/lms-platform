// Logic of the Coder API admin routes. The routes check the admin first and then call these.
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseMasterJson } from "../master-json";
import { planRow } from "../master-import";
import { saveMaster } from "../save-master";
import { isUuid } from "../structure";
import { CoderApiError, getAllEvents, getFixture, httpStatusFor, isFixtureUid, listFixtures } from "./client";
import { coderMasterFileName, matchSlugFor } from "./file-name";
import { coderToExportJson, WINDOW_LEAD_SECONDS } from "./to-export";
import { CODER_SPORTS } from "./types";

export type HandlerResult = { status: number; body: Record<string, unknown> };

const fail = (status: number, error: string, extra: Record<string, unknown> = {}): HandlerResult => ({
  status,
  body: { error, ...extra },
});

const apiFail = (e: unknown): HandlerResult => {
  if (e instanceof CoderApiError) return fail(httpStatusFor(e), e.message, { code: e.code });
  return fail(500, "Unexpected error talking to the Coder API.");
};

const SPORT_PARAMS: ReadonlySet<string> = new Set<string>([...CODER_SPORTS, "both"]);

/** GET fixtures between two dates (`to` is the day after the last day). */
export async function handleListFixtures(params: { from: string; to: string; sport: string }): Promise<HandlerResult> {
  const sport = params.sport.trim();
  if (sport) {
    const parts = sport.split(",").map((s) => s.trim());
    if (parts.some((p) => !SPORT_PARAMS.has(p))) return fail(400, "Unknown sport filter.");
  }
  try {
    const fixtures = await listFixtures({ from: params.from, to: params.to, sport: sport || undefined });
    return { status: 200, body: { fixtures } };
  } catch (e) {
    return apiFail(e);
  }
}

export type FetchMasterInput = {
  itemId: unknown;
  fixtureUid: unknown;
  mode: unknown;
  confirmReplace: unknown;
  userId: string;
};

/**
 * Fetch the master of a fixture and either preview it or save it as the check's master.
 * Preview never writes. Save refuses (409) to replace an existing master unless confirmReplace is true.
 */
export async function handleFetchMaster(admin: SupabaseClient, input: FetchMasterInput): Promise<HandlerResult> {
  if (!isUuid(input.itemId)) return fail(400, "item_id is required");
  const uid = typeof input.fixtureUid === "string" && /^\d+$/.test(input.fixtureUid.trim()) ? Number(input.fixtureUid) : input.fixtureUid;
  if (!isFixtureUid(uid)) return fail(400, "The fixture ID must be a positive whole number.");
  if (input.mode !== "preview" && input.mode !== "save") return fail(400, 'mode must be "preview" or "save"');
  const itemId = input.itemId;

  const { data: item } = await admin.from("accuracy_items").select("id, sport_id").eq("id", itemId).maybeSingle();
  if (!item) return fail(404, "Item not found");
  const { data: sport } = await admin.from("accuracy_sports").select("key").eq("id", item.sport_id).maybeSingle();
  const sportKey = (sport?.key as string | undefined) ?? null;
  const { data: current } = await admin
    .from("accuracy_item_masters")
    .select("file_name")
    .eq("item_id", itemId)
    .maybeSingle();
  const currentFile = (current?.file_name as string | undefined) ?? null;

  let fixture;
  let all;
  try {
    fixture = await getFixture(uid);
    all = await getAllEvents(uid);
  } catch (e) {
    return apiFail(e);
  }

  const converted = coderToExportJson({ fixture: { uid, homeTeam: fixture.homeTeam, awayTeam: fixture.awayTeam }, sessionId: all.session.id, events: all.events });
  if (!converted.ok) return fail(422, converted.message);
  // Marker on: the stored events carry the SportsCode XML window (decision 3).
  const parsed = parseMasterJson(converted.json, sportKey, { xmlWindow: true });
  if (!parsed.ok) return fail(422, parsed.error);

  const fileName = coderMasterFileName(uid, all.session.id);
  const matchSlug = matchSlugFor(fixture.competitionId, uid);
  const plan = planRow({ currentFile, confirmReplace: input.confirmReplace === true });

  if (input.mode === "preview") {
    return {
      status: 200,
      body: {
        mode: "preview",
        fixture: {
          uid,
          competitionName: fixture.competitionName,
          round: fixture.round,
          date: fixture.date,
          homeTeam: fixture.homeTeam,
          awayTeam: fixture.awayTeam,
          homeScore: fixture.homeScore,
          awayScore: fixture.awayScore,
        },
        session: { id: all.session.id, name: all.session.name ?? null, official: all.session.official ?? null, sessionCount: fixture.sessionCount },
        file_name: fileName,
        match_slug: matchSlug,
        events: converted.info.events,
        stats: parsed.statsFound,
        periods: converted.info.periods,
        skipped_unknown_team: converted.info.skippedUnknownTeam,
        window_lead_seconds: WINDOW_LEAD_SECONDS,
        will_replace: plan.status === "will_replace",
        current_file: currentFile,
      },
    };
  }

  if (!plan.write) {
    return fail(409, "This check already has a master. Confirm to replace it.", {
      will_replace: true,
      current_file: currentFile,
    });
  }
  const saved = await saveMaster(admin, { itemId, fileName, json: parsed.json, userId: input.userId });
  if (!saved.ok) return fail(500, saved.error);

  // Link the check to the fixture. fixture_uid needs migration 014; the master is already saved either way.
  const stamp = new Date().toISOString();
  let note: string | null = null;
  const withUid = await admin
    .from("accuracy_items")
    .update({ fixture_uid: uid, match_slug: matchSlug, updated_at: stamp })
    .eq("id", itemId);
  if (withUid.error) {
    const slugOnly = await admin.from("accuracy_items").update({ match_slug: matchSlug, updated_at: stamp }).eq("id", itemId);
    note = slugOnly.error
      ? "The master is saved, but the fixture could not be linked on the check. It is recorded in the master file name only."
      : "Run migration 014 to store the fixture ID on the check. For now it is recorded in the master file name only.";
  }
  return {
    status: 200,
    body: { success: true, file_name: fileName, stats: parsed.stats, events: converted.info.events, note },
  };
}
