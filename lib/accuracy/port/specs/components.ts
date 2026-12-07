// Specs of the ported small components. Imports are rewritten and UI strings go through i18n.
import type { PortSpec } from "../spec";

const comp = (name: string, source: string, target: string, extra: Partial<PortSpec> = {}): PortSpec => ({
  name,
  source,
  target,
  i18n: true,
  ...extra,
});

export const COMPONENT_SPECS: PortSpec[] = [
  comp("MasterEditModal", "components/MasterEditModal.tsx", "components/accuracy-compare/MasterEditModal.tsx"),
  comp("SkipControls", "components/video/SkipControls.tsx", "components/accuracy-compare/SkipControls.tsx"),
  comp("SportToggle", "components/SportToggle.tsx", "components/accuracy-compare/SportToggle.tsx", {
    patches: [
      {
        id: "P-s1",
        find: 'const OPTIONS: [SportFilter, string][] = [\n    ["all", "All sports"],\n    ["afl", "Aussie Rules"],\n    ["football", "Football"],\n];',
        replace:
          'const OPTIONS: { id: SportFilter; label: string }[] = [\n    { id: "all", label: "All sports" },\n    { id: "afl", label: "Aussie Rules" },\n    { id: "football", label: "Football" },\n];',
        reason: "Labels as label properties, so the i18n pass turns them into getters.",
      },
      {
        id: "P-s2",
        find: "{OPTIONS.map(([id, label]) => (",
        replace: "{OPTIONS.map(({ id, label }) => (",
        reason: "Follows P-s1.",
      },
    ],
  }),
  comp("AccuracyTrendChart", "app/accuracy-checks/AccuracyTrendChart.tsx", "components/accuracy-history/AccuracyTrendChart.tsx", {
    patches: [
      {
        id: "P-t1",
        find: 'name === "Trend" ? "Trend" : "Accuracy",',
        replace: 'name === "trend" ? bt("AccuracyTrendChart.trend") : bt("AccuracyTrendChart.accuracy"),',
        reason: "Tooltip series names go through the catalogs.",
      },
      { id: "P-t2", find: 'name="Accuracy"', replace: 'name="accuracy"', reason: "Series id; the tooltip formatter translates it." },
      { id: "P-t3", find: 'name="Trend"', replace: 'name="trend"', reason: "Series id; the tooltip formatter translates it." },
    ],
    addImports: ['import { bt } from "@/lib/accuracy/port/i18n-bridge";'],
  }),
  comp("SortableTh", "components/UI/SortableTh.tsx", "components/accuracy-disputes/SortableTh.tsx"),
  comp("DisputesDaily", "components/DisputesDaily.tsx", "components/accuracy-disputes/DisputesDaily.tsx", {
    patches: [
      {
        id: "P-r",
        find: "{RANGE_PRESETS.map((p) => (",
        replace:
          '{([\n            { key: "today", label: "Today" },\n            { key: "yesterday", label: "Yesterday" },\n            { key: "last7", label: "Last 7 days" },\n            { key: "week", label: "This week (Wed\\u2013Tue)" },\n            { key: "month", label: "This month" },\n          ] as typeof RANGE_PRESETS).map((p) => (',
        reason: "The preset labels live in a lib module that is not translated, so the page lists them itself.",
      },
    ],
  }),
  comp("DisputesDailyDrill", "components/DisputesDailyDrill.tsx", "components/accuracy-disputes/DisputesDailyDrill.tsx"),
  comp("DisputesPanel", "components/DisputesPanel.tsx", "components/accuracy-disputes/DisputesPanel.tsx", {
    addImports: ['import DisputeComments from "@/components/accuracy-disputes/DisputeComments";'],
    extractReturnsIn: ["statusLabel"],
    patches: [
      {
        id: "P-p",
        find: '            {d.status !== "open" && (\n                <p className="mt-1 text-xs text-slate-500">',
        replace:
          '            <DisputeComments disputeId={d.id} collapsed />\n            {d.status !== "open" && (\n                <p className="mt-1 text-xs text-slate-500">',
        reason: "Collapsed comment thread on every dispute row of the list.",
      },
    ],
    enOverrides: [
      { file: "DisputesPanel", sourceText: "Analyst correct", occurrence: 1, en: "Accepted (analyst correct)", vi: "Đã chấp nhận (người phân tích đúng)" },
      { file: "DisputesPanel", sourceText: "Master correct", occurrence: 1, en: "Rejected (master correct)", vi: "Đã từ chối (bản gốc đúng)" },
      { file: "DisputesPanel", sourceText: "Analyst correct", occurrence: 2, en: "Accept (analyst correct)", vi: "Chấp nhận (người phân tích đúng)" },
      { file: "DisputesPanel", sourceText: "Master correct", occurrence: 2, en: "Reject (master correct)", vi: "Từ chối (bản gốc đúng)" },
    ],
  }),
];
