// Runs the port pipeline over every spec. Used by drift.test.ts and by PORT_UPDATE=1.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { portFile } from "./port-file";
import { ALL_SPECS } from "./specs";
import type { PortResult, PortSpec } from "./spec";
import { MESSAGE_NAMESPACE } from "./spec";

export const DASHBOARD_ROOT =
  process.env.ACCURACY_REPORTING_UI_DIR || "C:\\Users\\AndyDin\\reporting-dashboard\\reporting-ui";
export const LMS_ROOT = process.cwd();

export const dashboardAvailable = () => existsSync(DASHBOARD_ROOT);

export function runSpec(spec: PortSpec): PortResult {
  const source = readFileSync(join(DASHBOARD_ROOT, spec.source), "utf8");
  return portFile(source, spec);
}

type Tree = { [k: string]: string | Tree };

function setKey(tree: Tree, path: string[], value: string, replace: boolean) {
  let cur = tree;
  for (const seg of path.slice(0, -1)) {
    const next = cur[seg];
    if (typeof next === "string" || next === undefined) cur[seg] = {};
    cur = cur[seg] as Tree;
  }
  const leaf = path[path.length - 1];
  if (replace || typeof cur[leaf] !== "string") cur[leaf] = value;
}

/** Writes every ported file and merges the extracted keys into messages/en.json and vi.json. */
export function writeAll(specs: PortSpec[] = ALL_SPECS): { files: number; keys: number } {
  const enPath = join(LMS_ROOT, "messages/en.json");
  const viPath = join(LMS_ROOT, "messages/vi.json");
  const en = JSON.parse(readFileSync(enPath, "utf8").replace(/^\uFEFF/, "")) as Tree;
  const vi = JSON.parse(readFileSync(viPath, "utf8").replace(/^\uFEFF/, "")) as Tree;
  let keys = 0;
  for (const spec of specs) {
    const r = runSpec(spec);
    const out = join(LMS_ROOT, spec.target);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, r.code, "utf8");
    for (const e of r.entries) {
      const path = [MESSAGE_NAMESPACE, ...e.key.split(".")];
      setKey(en, path, e.en, true);
      // vi: a value from an override always wins, otherwise keep what is there.
      setKey(vi, path, e.vi ?? "", e.vi !== undefined);
      keys++;
    }
  }
  writeFileSync(enPath, JSON.stringify(en, null, 2) + "\n", "utf8");
  writeFileSync(viPath, JSON.stringify(vi, null, 2) + "\n", "utf8");
  return { files: specs.length, keys };
}
