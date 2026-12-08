// Specs of the two big pages: the comparison page and the disputes page.
import type { EnOverride, Patch, PortSpec } from "../spec";
import { compareFeedbackPatches, disputesFeedbackPatches } from "./master-feedback";

const AC = "Accept (analyst correct)";
const RJ = "Reject (master correct)";
const AC_VI = "Chấp nhận (người phân tích đúng)";
const RJ_VI = "Từ chối (bản gốc đúng)";

const hide = 'style={{ display: "none" }}';

const CONFIRM_TEXT =
  "Accept without changing the master? Cancel, then use Edit master and Save to correct the master and accept in one step.";

const compareOverrides: EnOverride[] = [
  { file: "CompareClient", sourceText: "Analyst correct", occurrence: 1, en: AC, vi: AC_VI },
  { file: "CompareClient", sourceText: "Master correct", occurrence: 1, en: RJ, vi: RJ_VI },
];

const disputesOverrides: EnOverride[] = [
  { file: "DisputesClient", sourceText: "Analyst correct", occurrence: 1, en: "Accepted (analyst correct)", vi: "Đã chấp nhận (người phân tích đúng)" },
  { file: "DisputesClient", sourceText: "Master correct", occurrence: 1, en: "Rejected (master correct)", vi: "Đã từ chối (bản gốc đúng)" },
  { file: "DisputesClient", sourceText: "Analyst correct", occurrence: 2, en: AC, vi: AC_VI },
  { file: "DisputesClient", sourceText: "Master correct", occurrence: 2, en: RJ, vi: RJ_VI },
];

const comparePatches: Patch[] = [
  {
    id: "P-b1",
    find: '        {/* Upload row */}\n        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">',
    replace:
      '        {/* Upload row */}\n        {PORT.readOnlySource ? null : (\n        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">',
    reason: "Hide the master and learner upload row.",
  },
  {
    id: "P-b2",
    find: "        </div>\n\n        {/* Tolerance + time range controls (same row) */}",
    replace: "        </div>\n        )}\n\n        {/* Tolerance + time range controls (same row) */}",
    reason: "Closes P-b1.",
  },
  {
    id: "P-c1",
    find: '            {/* Save allocation bar */}\n            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">',
    replace:
      '            {/* Save allocation bar */}\n            {PORT.readOnlySource ? null : (\n            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">',
    reason: "Hide the save, update and override controls. The LMS grades from the Grade page.",
  },
  {
    id: "P-c2",
    find: "            </div>\n\n            {/* Team scope: applies to every section below */}",
    replace: "            </div>\n            )}\n\n            {/* Team scope: applies to every section below */}",
    reason: "Closes P-c1.",
  },
  {
    id: "P-w",
    find: "  const instances = jsonEventsToInstances(events, {\n    playerNumberByUid: playerNumberMapFromReport(parsed),\n  });\n  if (instances.length === 0) {",
    replace: "  const instances = instancesFromRaw(text);\n  if (instances.length === 0) {",
    reason:
      "A JSON file becomes instances through the same function as the server grade (instancesFromJson via the registry): sport, stat scope and the master's XML window marker.",
  },
  {
    id: "P-d",
    find: "                    onClick={() => setTrainingOpen(true)}",
    replace: `                    onClick={() => setTrainingOpen(true)}\n                    ${hide}`,
    reason: "Training plan is not requested.",
  },
  {
    id: "P-e1",
    find: "    loadedCheckId != null &&\n    !!user &&\n    !!user.analyst_name &&",
    replace: "    loadedCheckId != null &&\n    PORT.disputesEnabled &&\n    !!user &&\n    !!user.analyst_name &&",
    reason: "No flag button when the attempt is not anchored.",
  },
  {
    id: "P-e2",
    find: "      hasCheck: loadedCheckId != null,",
    replace: "      hasCheck: loadedCheckId != null && PORT.disputesEnabled,",
    reason: "Same, for the missed and extra arm used by admins.",
  },
  {
    id: "P-e3",
    find: '  const canEditMaster =\n    user?.role === "admin" || user?.role === "super_admin";',
    replace: '  const canEditMaster =\n    PORT.anchored &&\n    (user?.role === "admin" || user?.role === "super_admin");',
    reason: "Master edits are disabled when the attempt is not anchored.",
  },
  {
    id: "P-f",
    find: "        {/* Video URL + Watch */}",
    replace: "        <PortScopeBanner />\n\n        {/* Video URL + Watch */}",
    reason: "Scope chip, master version, stale flag, legacy and unanchored notices.",
  },
  {
    id: "P-l",
    find: "      await resolveDispute(dispute.id, status, user?.username ?? null, note);",
    replace: `      if (status === "confirmed" && !PORT.masterSaved && !window.confirm(${JSON.stringify(CONFIRM_TEXT)})) return;\n      await resolveDispute(dispute.id, status, user?.username ?? null, note);`,
    reason: "Explicit accept without a master change, unless the master was saved in this session.",
  },
  {
    id: "P-n",
    find: '        <input\n          value={note}\n          onChange={(e) => setNote(e.target.value)}\n          placeholder="Resolution note (optional)"',
    replace:
      '        {dispute && <DisputeComments disputeId={dispute.id} compact />}\n        <input\n          value={note}\n          onChange={(e) => setNote(e.target.value)}\n          placeholder="Resolution note (optional)"',
    reason: "Comment thread in the flag dialog for a supervisor resolving.",
  },
  {
    id: "P-n2",
    find: '      <label className="mb-1 block text-[11px] font-medium text-slate-500">\n        Category',
    replace:
      '      {dispute && <DisputeComments disputeId={dispute.id} compact />}\n      <label className="mb-1 block text-[11px] font-medium text-slate-500">\n        Category',
    reason: "Comment thread in the flag dialog for the learner who already flagged the row.",
  },
  {
    id: "P-o1",
    find: "                      onClick={downloadMaster}",
    replace: `                      onClick={downloadMaster}\n                      ${hide}`,
    reason: "Download corrected writes the edited marker. Not requested.",
  },
  {
    id: "P-o2",
    find: "                      onClick={downloadMasterJson}",
    replace: `                      onClick={downloadMasterJson}\n                      ${hide}`,
    reason: "Same as P-o1.",
  },
];

const disputesPatches: Patch[] = [
  {
    id: "P-dc",
    find: "    // The Daily tab is a dated history view: it keeps archived disputes.\n",
    replace:
      "    // The Daily tab is a dated history view: it keeps archived disputes.\n    // Intended dashboard parity (accepted by the user): the Show archived toggle does not filter\n    // this tab, so daily totals for older dates stay complete.\n",
    reason: "Document that the Daily tab ignoring the archive toggle is deliberate.",
  },  {
    id: "P-g",
    find: '{(["disputes", "dashboard", "bymaster", "daily"] as const)\n                        .filter((t) => (t !== "bymaster" && t !== "daily") || canResolve)',
    replace:
      '{(["disputes", "daily"] as ("disputes" | "dashboard" | "bymaster" | "daily")[])\n                        .filter((t) => t !== "daily" || canResolve)',
    reason: "Remove the Dashboard and By master tabs.",
  },
  {
    id: "P-g2",
    find: 'setTab("bymaster");',
    replace: 'setTab("disputes");',
    count: 2,
    reason: "The two view-this-master shortcuts land on the disputes list.",
  },
  {
    id: "P-h1",
    find: "{canResolve && g.masterFile && (",
    replace: "{false && canResolve && g.masterFile && (",
    reason: "Hide View all disputes for this master.",
  },
  {
    id: "P-h2",
    find: "{canResolve && g.analyst && (",
    replace: "{false && canResolve && g.analyst && (",
    reason: "Hide Message analyst (messages are not wired).",
  },
  {
    id: "P-i",
    find: "const res = await propagateMasterCorrection(fileName, correctedMaster);",
    replace: "const res = await propagateMasterCorrection(fileName, correctedMaster, { disputeId: d.id });",
    reason: "Link the master save to the dispute.",
  },
  {
    id: "P-j",
    find: "await resolveDispute(disputeId, status, user?.username ?? null, note);",
    replace: `if (status === "confirmed" && !window.confirm(${JSON.stringify(CONFIRM_TEXT)})) return;\n            await resolveDispute(disputeId, status, user?.username ?? null, note);`,
    reason: "Explicit accept without a master change.",
  },
  {
    id: "P-k",
    find: "            // Refresh the disputes page so its list/meta reflect the new master.\n            await onSaved?.();",
    replace:
      '            // Refresh the disputes page so its list/meta reflect the new master.\n            await onSaved?.();\n            if (d.status === "open") onClose();',
    reason: "Close the dialog after a save linked to the dispute.",
  },
  {
    id: "P-m",
    find: '                    {open && canResolve && (\n                        <div className="flex flex-wrap items-center gap-2">',
    replace:
      '                    <DisputeComments disputeId={d.id} />\n                    {open && canResolve && (\n                        <div className="flex flex-wrap items-center gap-2">',
    reason: "Comment thread in the review pop-up.",
  },
  {
    id: "P-l1",
    find: '{t === "bymaster" ? "By master" : t}',
    replace: '{t === "bymaster" ? "By master" : t === "daily" ? "Daily" : "Disputes"}',
    reason: "The tab name is an enum value, so spell the labels out and let the i18n pass translate them.",
  },
  {
    id: "P-l2",
    find: "                                {f}\n",
    replace: '                                {f === "open" ? "Open" : f === "resolved" ? "Resolved" : "All"}\n',
    reason: "The status filter button shows an enum value; spell the labels out for translation.",
  },
  {
    id: "P-l3",
    find: 'No {filter === "all" ? "" : filter} disputes.',
    replace: '{filter === "all" ? "No disputes." : filter === "open" ? "No open disputes." : "No resolved disputes."}',
    reason: "The empty text interpolated an enum value; use one whole sentence per filter.",
  },
];

export const PAGE_SPECS: PortSpec[] = [
  {
    name: "CompareClient",
    source: "app/accuracy-compare/page.tsx",
    target: "components/accuracy-compare/CompareClient.tsx",
    i18n: true,
    patches: [...comparePatches, ...compareFeedbackPatches],
    enOverrides: compareOverrides,
    addImports: [
      'import { PORT, PortScopeBanner } from "@/lib/accuracy/port/context";',
      'import DisputeComments from "@/components/accuracy-disputes/DisputeComments";',
    ],
    relativeMap: {
      "./dispute-permissions": "@/lib/accuracy/port/dispute-permissions",
      "./review-seek": "@/lib/accuracy/port/review-seek",
      "./ManageMastersDialog": "@/lib/accuracy/port/stubs/ManageMastersDialog",
    },
    symbolRedirects: [
      {
        from: "@/lib/comparison/json-adapter",
        name: "serializeInstancesToJson",
        to: "@/lib/accuracy/port/api/serialize",
      },
    ],
  },
  {
    name: "DisputesClient",
    source: "app/disputes/page.tsx",
    target: "components/accuracy-disputes/DisputesClient.tsx",
    i18n: true,
    patches: [...disputesPatches, ...disputesFeedbackPatches],
    enOverrides: disputesOverrides,
    addImports: ['import DisputeComments from "@/components/accuracy-disputes/DisputeComments";'],
    symbolRedirects: [
      {
        from: "@/lib/comparison/json-adapter",
        name: "serializeInstancesToJson",
        to: "@/lib/accuracy/port/api/serialize",
      },
    ],
  },
];
