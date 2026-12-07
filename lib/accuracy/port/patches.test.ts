// The patch outputs of the two big pages, checked on the generated files, and the copied
// snippets of the stubs against the dashboard source.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { read } from "./generated-files";
import { DASHBOARD_ROOT } from "./generate";
import { PAGE_SPECS } from "./specs/pages";

const compare = read("components/accuracy-compare/CompareClient.tsx");
const disputes = read("components/accuracy-disputes/DisputesClient.tsx");

describe("patch outputs", () => {
  it("P-k closes the dialog after the save that was linked to the dispute", () => {
    expect(disputes).toMatch(/await onSaved\?\.\(\);\n\s+if \(d\.status === "open"\) onClose\(\);/);
  });
  it("P-i links the master save to the dispute", () => {
    expect(disputes).toContain("propagateMasterCorrection(fileName, correctedMaster, { disputeId: d.id })");
  });
  it("P-l asks before accepting without a master change, and not after a save in this session", () => {
    const i = compare.indexOf("await resolveDispute(dispute.id");
    expect(i).toBeGreaterThan(0);
    const before = compare.slice(Math.max(0, i - 400), i);
    expect(before).toContain("window.confirm(");
    expect(before).toContain("!PORT.masterSaved");
  });
  it("P-j asks before accepting on the disputes page", () => {
    const i = disputes.indexOf("await resolveDispute(disputeId");
    expect(disputes.slice(Math.max(0, i - 400), i)).toContain("window.confirm(");
  });
  it("the confirm strings go through i18n", () => {
    expect(compare).not.toMatch(/window\.confirm\(\s*"Accept without/);
    expect(disputes).not.toMatch(/window\.confirm\(\s*"Accept without/);
    expect(compare).toMatch(/window\.confirm\(tx\("CompareClient\.accept_without_changing_the_master_cance"\)\)/);
    expect(disputes).toMatch(/window\.confirm\(tx\("DisputesClient\.accept_without_changing_the_master_cance"\)\)/);
  });
  it("P-b, P-c hide the upload row and the save bar behind PORT.readOnlySource", () => {
    expect(compare.match(/PORT\.readOnlySource \? null : \(/g)).toHaveLength(2);
  });
  it("P-e gates flagging and master edits on anchored files", () => {
    expect(compare).toContain("PORT.disputesEnabled &&");
    expect(compare).toMatch(/const canEditMaster =\s+PORT\.anchored &&/);
  });
  it("P-g removes the Dashboard and By master tabs", () => {
    expect(disputes).toContain('(["disputes", "daily"] as');
    expect(disputes).not.toContain('setTab("bymaster")');
  });
  it("comment threads are mounted in the three places", () => {
    expect(compare).toContain("<DisputeComments disputeId={dispute.id} compact />");
    expect(disputes).toContain("<DisputeComments disputeId={d.id} />");
    expect(read("components/accuracy-disputes/DisputesPanel.tsx")).toContain("<DisputeComments disputeId={d.id} collapsed />");
  });
  it("every patch of the page specs has a reason and an id", () => {
    for (const s of PAGE_SPECS) for (const p of s.patches ?? []) expect(p.reason.length, p.id).toBeGreaterThan(5);
  });
});

function topLevel(source: string, name: string): string | null {
  const sf = ts.createSourceFile("x.ts", source, ts.ScriptTarget.Latest, true);
  for (const s of sf.statements) {
    if (ts.isFunctionDeclaration(s) && s.name?.text === name) return s.getText(sf);
    if (ts.isVariableStatement(s)) {
      for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === name) return d.getText(sf);
    }
  }
  return null;
}

const squash = (s: string) => s.replace(/\/\/[^\n]*/g, "").replace(/\s+/g, "").replace(/[;,]/g, "");

describe.skipIf(!existsSync(DASHBOARD_ROOT))("copied snippets of the stubs match the dashboard", () => {
  it("masterKey", () => {
    const a = topLevel(readFileSync(join(DASHBOARD_ROOT, "lib/api/masterGroup.ts"), "utf8"), "masterKey")!;
    const b = topLevel(read("lib/accuracy/port/api/masterGroup.ts"), "masterKey")!;
    expect(squash(b.replace(/^export\s+/, ""))).toBe(squash(a.replace(/^export\s+/, "")));
  });
  it("groupOfCategory", () => {
    const a = topLevel(readFileSync(join(DASHBOARD_ROOT, "lib/analytics/disputeDashboard.ts"), "utf8"), "groupOfCategory")!;
    const b = topLevel(read("lib/accuracy/port/stubs/disputeDashboard.ts"), "groupOfCategory")!;
    expect(squash(b)).toBe(squash(a));
  });
  it("the check group labels and the error type labels have the dashboard texts", () => {
    const dash = readFileSync(join(DASHBOARD_ROOT, "lib/analytics/disputeDashboard.ts"), "utf8");
    for (const text of ["All", "Specific check", "Full game", "Golden", "Other"]) expect(dash).toContain(`"${text}"`);
    const stub = read("lib/accuracy/port/stubs/disputeDashboard.ts");
    for (const text of ["All", "Specific check", "Full game", "Golden", "Other"]) expect(stub).toContain(`"${text}"`);
    const plan = readFileSync(join(DASHBOARD_ROOT, "lib/comparison/trainingPlan.ts"), "utf8");
    const mine = read("lib/accuracy/port/stubs/trainingPlan.ts");
    for (const text of ["Missed", "Extra", "Wrong player", "Wrong stat", "Wrong team"]) {
      expect(plan).toContain(`"${text}"`);
      expect(mine).toContain(`"${text}"`);
    }
  });
});
