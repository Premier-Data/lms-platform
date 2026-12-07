// Specs of the pure modules and their tests. Imports are rewritten, nothing else changes.
import type { PortSpec } from "../spec";

const mod = (name: string, source: string, target: string, extra: Partial<PortSpec> = {}): PortSpec => ({
  name,
  source,
  target,
  ...extra,
});

const compare = (name: string, extra: Partial<PortSpec> = {}) =>
  mod(name, `lib/comparison/${name}.ts`, `lib/accuracy/compare/${name}.ts`, {
    keepRelative: ["./xml-compare", "./player-accuracy"],
    ...extra,
  });

export const MODULE_SPECS: PortSpec[] = [
  compare("insights"),
  compare("player-accuracy"),
  compare("afl-player-accuracy"),
  compare("player-category-tally"),
  compare("check-category"),
  compare("sort-analyst-options"),
  compare("trainingPlanFocus", {
    relativeMap: {
      "./trainingPlan": "@/lib/accuracy/port/stubs/trainingPlan",
      "./trainingPlanDrills": "@/lib/accuracy/port/stubs/trainingPlanDrills",
    },
    keepRelative: ["./xml-compare"],
  }),
  mod("archive", "lib/disputes/archive.ts", "lib/accuracy/disputes/archive.ts", {
    keepRelative: ["./dailyBreakdown"],
  }),
  mod("dailyBreakdown", "lib/disputes/dailyBreakdown.ts", "lib/accuracy/disputes/dailyBreakdown.ts"),
  mod("bulkResolve", "lib/disputes/bulkResolve.ts", "lib/accuracy/disputes/bulkResolve.ts"),
  mod("checkTypeFilter", "lib/disputes/checkTypeFilter.ts", "lib/accuracy/disputes/checkTypeFilter.ts", {
    addImports: ['import { btOr } from "@/lib/accuracy/port/i18n-bridge";'],
    patches: [
      {
        id: "P-u",
        find: 'return g === "other" ? "Uncategorised" : CHECK_GROUP_LABELS[g];',
        replace: 'return g === "other" ? btOr("shim.group_uncategorised", "Uncategorised") : CHECK_GROUP_LABELS[g];',
        reason: "Translated label for the Uncategorised group.",
      },
    ],
  }),
  mod("tableSort", "lib/tableSort.ts", "lib/accuracy/disputes/tableSort.ts"),
  mod("dispute-permissions", "app/accuracy-compare/dispute-permissions.ts", "lib/accuracy/port/dispute-permissions.ts"),
  mod("review-seek", "app/accuracy-compare/review-seek.ts", "lib/accuracy/port/review-seek.ts"),
  // Dashboard tests, copied next to their modules.
  mod("archive.test", "lib/disputes/archive.test.ts", "lib/accuracy/disputes/archive.test.ts", {
    keepRelative: ["./archive"],
  }),
  mod("dailyBreakdown.test", "lib/disputes/dailyBreakdown.test.ts", "lib/accuracy/disputes/dailyBreakdown.test.ts", {
    keepRelative: ["./dailyBreakdown"],
  }),
  mod("bulkResolve.test", "lib/disputes/bulkResolve.test.ts", "lib/accuracy/disputes/bulkResolve.test.ts", {
    keepRelative: ["./bulkResolve"],
  }),
  mod("checkTypeFilter.test", "lib/disputes/checkTypeFilter.test.ts", "lib/accuracy/disputes/checkTypeFilter.test.ts", {
    keepRelative: ["./checkTypeFilter"],
  }),
  mod("dispute-permissions.test", "app/accuracy-compare/dispute-permissions.test.ts", "lib/accuracy/port/dispute-permissions.test.ts", {
    keepRelative: ["./dispute-permissions"],
  }),
  mod("review-seek.test", "app/accuracy-compare/review-seek.test.ts", "lib/accuracy/port/review-seek.test.ts", {
    keepRelative: ["./review-seek"],
  }),
];
