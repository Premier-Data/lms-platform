// Drift: each copy must equal the dashboard source apart from its header and
// the one documented edit. Skipped when the dashboard folder is not on this machine.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";

const ROOT = process.env.ACCURACY_REPORTING_UI_DIR || "C:\\Users\\AndyDin\\reporting-dashboard\\reporting-ui";
const SRC_DIR = join(ROOT, "lib", "comparison");
const norm = (s: string) => s.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
const stripHeader = (s: string) =>
  s.replace(/^\/\/ @@COPY-HEADER-BEGIN\n[\s\S]*?\/\/ @@COPY-HEADER-END\n/, "");

// The only permitted edit: `export` added to an existing helper.
const EDITS: Record<string, (s: string) => string> = {
  "xml-compare.ts": (s) =>
    s.replace("\nfunction sameBaseAction(", "\nexport function sameBaseAction("),
};

describe.skipIf(!existsSync(SRC_DIR))("copies match the dashboard source", () => {
  for (const f of ["xml-compare.ts", "json-adapter.ts", "overlap-window.ts"]) {
    it(f, () => {
      const copy = norm(readFileSync(join(__dirname, f), "utf8"));
      expect(copy.startsWith("// @@COPY-HEADER-BEGIN\n")).toBe(true);
      const source = norm(readFileSync(join(SRC_DIR, f), "utf8"));
      const expected = (EDITS[f] ?? ((s) => s))(source);
      expect(stripHeader(copy)).toBe(expected);
    });
  }
});
