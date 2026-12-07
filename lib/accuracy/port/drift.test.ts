// Drift: every ported file equals the pipeline output on the live dashboard source.
// Skipped when the dashboard folder is not on this machine. PORT_UPDATE=1 rewrites the outputs.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dashboardAvailable, LMS_ROOT, runSpec, writeAll } from "./generate";
import { normalise } from "./port-file";
import { ALL_SPECS } from "./specs";

const update = process.env.PORT_UPDATE === "1";

describe.skipIf(!dashboardAvailable())("ported files match the dashboard source", () => {
  if (update) {
    it("PORT_UPDATE: regenerates every ported file and the message keys", () => {
      const r = writeAll();
      expect(r.files).toBe(ALL_SPECS.length);
    });
  }
  for (const spec of ALL_SPECS) {
    it(spec.target, () => {
      const expected = runSpec(spec).code;
      const actual = normalise(readFileSync(join(LMS_ROOT, spec.target), "utf8"));
      expect(actual).toBe(expected);
    }, 60_000);
  }
});
