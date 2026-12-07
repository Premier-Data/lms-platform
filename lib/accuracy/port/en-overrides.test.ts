// Accept and reject wording (round 4 MEDIUM 3, round 5 R5-2 and R5-3).
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import vi from "../../../messages/vi.json";
import { registerTranslator } from "./i18n-bridge";
import { portFile } from "./port-file";
import { ALL_SPECS } from "./specs";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dashboardAvailable, DASHBOARD_ROOT } from "./generate";

type Tree = Record<string, unknown>;
const get = (messages: unknown, key: string): string | undefined =>
  key
    .split(".")
    .reduce<unknown>((cur, seg) => (cur && typeof cur === "object" ? (cur as Tree)[seg] : undefined), (messages as Tree).accuracyCompare) as string | undefined;

const specNames = new Set(ALL_SPECS.map((s) => s.name));
const overrides = ALL_SPECS.flatMap((s) => (s.enOverrides ?? []).map((o) => ({ spec: s, o })));

describe("enOverrides", () => {
  it("has the ten original overrides, and each file is the name of an existing spec", () => {
    expect(overrides).toHaveLength(10);
    for (const { o, spec } of overrides) {
      expect(specNames.has(o.file), o.file).toBe(true);
      expect(o.file).toBe(spec.name);
    }
  });

  it("keys the overrides to the ported file name, not the dashboard file", () => {
    for (const { o } of overrides) expect(o.file).toMatch(/^(DisputesPanel|CompareClient|DisputesClient)$/);
  });

  it.skipIf(!dashboardAvailable())("each override resolves to exactly one key whose source text matches, and en and vi hold the values", () => {
    for (const { spec, o } of overrides) {
      const source = readFileSync(join(DASHBOARD_ROOT, spec.source), "utf8");
      const result = portFile(source, spec);
      const key = result.entries.filter((e) => e.sourceText === o.sourceText)[o.occurrence - 1];
      expect(key, `${o.file} ${o.sourceText} #${o.occurrence}`).toBeDefined();
      expect(key.overridden).toBe(true);
      expect(get(en, key.key)).toBe(o.en);
      expect(get(vi, key.key)).toBe(o.vi);
      // Only the overridden entries carry the override, so the key is unique.
      expect(result.entries.filter((e) => e.key === key.key)).toHaveLength(1);
    }
  });

  it("no committed value for the overridden keys starts with Analyst or Master", () => {
    for (const { spec, o } of overrides) {
      expect(o.en.startsWith("Analyst") || o.en.startsWith("Master")).toBe(false);
      expect(o.en).toMatch(/^(Accept|Reject)/);
      void spec;
    }
    for (const file of ["DisputesPanel", "DisputesClient", "CompareClient"]) {
      const section = ((en as unknown as { accuracyCompare: Tree }).accuracyCompare[file] ?? {}) as Record<string, string>;
      for (const [k, v] of Object.entries(section)) {
        if (/^(analyst_correct|master_correct)/.test(k)) expect(v, `${file}.${k}`).toMatch(/^(Accept|Reject)/);
      }
    }
  });
});

describe("statusLabel", () => {
  it("returns the override values in en and in vi, and Open", async () => {
    const { statusLabel } = await import("../../../components/accuracy-disputes/DisputesPanel");
    for (const [locale, messages] of [["en", en], ["vi", vi]] as const) {
      registerTranslator((key) => get(messages, key) ?? key);
      const confirmed = statusLabel("confirmed");
      const denied = statusLabel("denied");
      const open = statusLabel("open");
      if (locale === "en") {
        expect(confirmed).toBe("Accepted (analyst correct)");
        expect(denied).toBe("Rejected (master correct)");
        expect(open).toBe("Open");
      } else {
        expect(confirmed).toBe("Đã chấp nhận (người phân tích đúng)");
        expect(denied).toBe("Đã từ chối (bản gốc đúng)");
        expect(open).toBe("Đang mở");
        for (const [v, e] of [[confirmed, "Accepted (analyst correct)"], [denied, "Rejected (master correct)"], [open, "Open"]]) {
          expect(v.trim()).not.toBe("");
          expect(v).not.toBe(e);
        }
      }
    }
    registerTranslator(null);
  });
});
