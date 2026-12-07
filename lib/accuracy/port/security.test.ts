// The service role key and the dashboard project never reach client code.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const FORBIDDEN = ["createAdminClient", "SUPABASE_SERVICE_ROLE_KEY", "uizimmfujhpuiqhjofzf"];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name)) out.push(full);
  }
  return out;
}

describe("client code", () => {
  for (const dir of ["components", "lib/accuracy/port"]) {
    it(`${dir} never mentions the admin client, the service key or the dashboard project`, () => {
      for (const file of walk(join(ROOT, dir))) {
        const text = readFileSync(file, "utf8");
        for (const word of FORBIDDEN) expect(text.includes(word), `${file} contains ${word}`).toBe(false);
      }
    });
  }

  it("the route files that use the admin client are server routes", () => {
    const routes = walk(join(ROOT, "app/api/accuracy")).concat(walk(join(ROOT, "app/api/admin/accuracy/masters")));
    for (const file of routes) expect(readFileSync(file, "utf8")).not.toMatch(/"use client"/);
  });

  it("no new file carries the dashboard project reference", () => {
    for (const dir of ["lib/accuracy", "app/api/accuracy", "app/(app)/accuracy", "supabase/migrations"]) {
      for (const file of walk(join(ROOT, dir))) {
        expect(readFileSync(file, "utf8").includes("uizimmfujhpuiqhjofzf"), file).toBe(false);
      }
    }
  });
});
