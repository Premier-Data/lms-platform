// Shared test data: one soccer item with a stored master, one learner attempt and its disputes.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Viewer } from "../auth";
import { gradeAttempt } from "../grade-attempt";
import { adminClient, makeDb, rlsPolicies, sessionClient, type FakeDb, type Row } from "./fake-supabase";

const FIX = join(process.cwd(), "lib/accuracy/compare/__fixtures__");
// The fixture master names its Save-coded keeper events Claimed / Keeper Throw Successful / Goal Kick Successful, and
// the grader now reads those names. The tests here need master rows that disagree with the learner (wrong_stat), so the
// names are set back to "Save": a master that really coded those events as saves.
const teamtrackMaster = JSON.parse(readFileSync(join(FIX, "pd-834-35379-Teamtrack_session.json"), "utf8"));
for (const e of teamtrackMaster.allStatistics) if (e.statTypeCode === "Save") e.statTypeName = "Save";
export const masterText = JSON.stringify(teamtrackMaster);
export const learnerText = readFileSync(join(FIX, "pd-834-35379-Training.json"), "utf8");
export const OFFENSIVE = ["Goal", "Claimed", "KeeperThrowSuccessful", "ShotSaved", "Save", "Punch", "GoalKickSuccessful", "ShotOffTarget", "Rebound"];

export const ADMIN = "00000000-0000-4000-8000-0000000000a1";
export const SUPER = "00000000-0000-4000-8000-0000000000a2";
export const L1 = "00000000-0000-4000-8000-0000000000b1";
export const L2 = "00000000-0000-4000-8000-0000000000b2";
export const ITEM = "11111111-1111-4111-8111-111111111111";
export const STEP = "22222222-2222-4222-8222-222222222222";
export const SPORT = "33333333-3333-4333-8333-333333333333";
export const RESULT = "44444444-4444-4444-8444-444444444444";
export const RESULT2 = "44444444-4444-4444-8444-444444444445";
export const V1 = "55555555-5555-4555-8555-555555555551";

export const NAMES: Record<string, string> = { [ADMIN]: "Ada Admin", [SUPER]: "Sam Super", [L1]: "Lee Learner", [L2]: "Lou Other" };

export function viewerOf(userId: string): Viewer {
  const isAdmin = userId === ADMIN || userId === SUPER;
  return { userId, isAdmin, fullName: NAMES[userId] ?? "Someone", email: null };
}

export function seed(over: { master?: string; learner?: string } = {}) {
  const master = over.master ?? masterText;
  const learner = over.learner ?? learnerText;
  const graded = gradeAttempt({ masterJson: master, learnerJson: learner, tolerance: 3, masterFileName: "master.json", sportKey: "soccer", statCodes: OFFENSIVE })!;
  const db: FakeDb = makeDb({
    user_roles: [
      { user_id: ADMIN, role: "admin" },
      { user_id: SUPER, role: "super_admin" },
      { user_id: L1, role: "learner" },
      { user_id: L2, role: "learner" },
    ],
    profiles: Object.entries(NAMES).map(([id, full_name]) => ({ id, full_name })),
    accuracy_sports: [{ id: SPORT, key: "soccer", name: "Soccer" }],
    accuracy_rounds: [],
    accuracy_stat_categories: [{ id: "tpl-1", name: "Offensive", stat_codes: OFFENSIVE }],
    accuracy_items: [
      { id: ITEM, kind: "specific_stats", title: "Round 1 - Offensive", sport_id: SPORT, round_id: null, category_id: "tpl-1", video_url: "https://v/1" },
    ],
    path_accuracy_steps: [{ id: STEP, item_id: ITEM }],
    accuracy_item_masters: [{ item_id: ITEM, file_name: "master.json", master_json: master, version: 1, uploaded_by: null }],
    accuracy_master_versions: [
      { id: V1, item_id: ITEM, version: 1, file_name: "master.json", master_json: master, created_by: null, created_at: "2026-01-01T00:00:00Z", source: "backfill", reason: null, source_dispute_id: null },
    ],
    accuracy_results: [
      {
        id: RESULT, check_no: 1035, step_id: STEP, user_id: L1, created_at: "2026-05-01T00:00:00Z",
        master_file_name: "master.json", learner_file_name: "learner.json", tolerance: 3, ...graded.columns,
        stats_compared: OFFENSIVE, sport_id: SPORT, template_id: "tpl-1", master_version_id: V1, graded_with_version: 1,
      },
    ],
    accuracy_result_files: [{ result_id: RESULT, learner_json: learner }],
    accuracy_disputes: [],
    accuracy_dispute_comments: [],
    notifications: [],
  });
  // Database triggers of migration 009 for accuracy_item_masters.
  db.beforeUpdate = (table, row, values) => {
    if (table !== "accuracy_item_masters") return;
    if (values.master_json !== undefined && values.master_json !== row.master_json) {
      values.version = row.version + 1;
      db.tables.accuracy_master_versions.push({
        id: `ver-${row.item_id}-${values.version}`,
        item_id: row.item_id,
        version: values.version,
        file_name: values.file_name ?? row.file_name,
        master_json: values.master_json,
        created_by: values.uploaded_by ?? null,
        created_at: new Date().toISOString(),
        source: "upload",
        reason: null,
        source_dispute_id: null,
      });
    }
  };
  return { db, graded };
}

export const auth = { users: { [ADMIN]: { email: "ada@x.com" }, [L1]: { email: "lee@x.com" }, [L2]: { email: "lou@x.com" } } };

export function depsFor(db: FakeDb, userId: string | null, notified: any[] = []) {
  const viewer = userId ? viewerOf(userId) : null;
  return {
    session: sessionClient(db, userId ? { id: userId } : null, rlsPolicies(db)),
    admin: adminClient(db, auth),
    viewer: viewer as Viewer,
    notify: async (rows: any[]) => {
      notified.push(...rows);
      return { ok: true };
    },
  };
}

export type { Row };
