import { describe, expect, it } from "vitest";
import { applyPatches, portFile, stripHeader } from "./port-file";
import type { PortSpec } from "./spec";

const base: PortSpec = { name: "M", source: "lib/comparison/m.ts", target: "lib/accuracy/compare/m.ts" };

describe("patches", () => {
  it("requires exactly the expected number of matches and names the patch", () => {
    const spec: PortSpec = { ...base, patches: [{ id: "P-x", find: "foo", replace: "bar", reason: "r" }] };
    expect(() => portFile("none here", spec)).toThrow("patch P-x no longer applies (found 0, expected 1)");
    expect(() => portFile("foo foo", spec)).toThrow("patch P-x no longer applies (found 2, expected 1)");
    expect(portFile("a foo b", spec).code).toContain("a bar b");
  });
  it("honours count and reports the match counts", () => {
    const spec: PortSpec = { ...base, patches: [{ id: "P-2", find: "foo", replace: "bar", count: 2, reason: "r" }] };
    const r = portFile("foo foo", spec);
    expect(r.patchCounts).toEqual({ "P-2": 2 });
    expect(applyPatches("foo foo", spec).text).toBe("bar bar");
  });
});

describe("portFile", () => {
  const source = `"use client";\nimport { x } from "@/lib/comparison/xml-compare";\nimport { y } from "@/lib/api/disputes";\nexport const z = x + y;\n`;

  it("rewrites imports and adds a header and extra imports after the directive", () => {
    const r = portFile(source, { ...base, addImports: ['import { PORT } from "@/lib/accuracy/port/context";'] });
    expect(r.code.startsWith("// @@COPY-HEADER-BEGIN\n")).toBe(true);
    expect(r.code).toContain('from "@/lib/accuracy/compare/xml-compare"');
    expect(r.code).toContain('from "@/lib/accuracy/port/api/disputes"');
    expect(r.code.indexOf('"use client"')).toBeLessThan(r.code.indexOf("import { PORT }"));
    expect(stripHeader(r.code).startsWith('"use client";')).toBe(true);
  });

  it("is stable when run twice on the same source", () => {
    const spec: PortSpec = { ...base, i18n: true };
    expect(portFile(source, spec).code).toBe(portFile(source, spec).code);
  });

  it("normalises CRLF and a byte order mark", () => {
    expect(portFile("\uFEFFexport const a = 1;\r\n", base).code).toBe(portFile("export const a = 1;\n", base).code);
  });

  it("splits a named symbol out of a shared import (symbol redirect)", () => {
    const src = `import { a, serializeInstancesToJson, b } from "@/lib/comparison/json-adapter";\nexport { a, b, serializeInstancesToJson };\n`;
    const r = portFile(src, {
      ...base,
      symbolRedirects: [{ from: "@/lib/comparison/json-adapter", name: "serializeInstancesToJson", to: "@/lib/accuracy/port/api/serialize" }],
    });
    expect(r.code).toContain('import { a, b } from "@/lib/accuracy/compare/json-adapter";');
    expect(r.code).toContain('import { serializeInstancesToJson } from "@/lib/accuracy/port/api/serialize";');
  });

  it("redirects a lone import of the symbol", () => {
    const src = `import { serializeInstancesToJson } from "@/lib/comparison/json-adapter";\n`;
    const r = portFile(src, {
      ...base,
      symbolRedirects: [{ from: "@/lib/comparison/json-adapter", name: "serializeInstancesToJson", to: "@/lib/accuracy/port/api/serialize" }],
    });
    expect(r.code).not.toContain("compare/json-adapter");
    expect(r.code).toContain("port/api/serialize");
  });

  it("rewrites dynamic imports", () => {
    const r = portFile(`export const f = () => import("@/lib/exports/disputeDailyExcel");\n`, base);
    expect(r.code).toContain("@/lib/accuracy/port/stubs/disputeDailyExcel");
  });

  it("fails on an unmapped alias and an unmapped relative import", () => {
    expect(() => portFile(`import x from "@/lib/supabase";\n`, base)).toThrow(/unmapped import/);
    expect(() => portFile(`import x from "./nothing";\n`, base)).toThrow(/unmapped relative import/);
    expect(portFile(`import x from "./ok";\n`, { ...base, keepRelative: ["./ok"] }).code).toContain('"./ok"');
    expect(portFile(`import x from "./m";\n`, { ...base, relativeMap: { "./m": "@/lib/accuracy/port/stubs/m" } }).code).toContain("port/stubs/m");
  });

  it("leaves package imports alone", () => {
    expect(portFile(`import { useState } from "react";\n`, base).code).toContain('from "react"');
  });
});
