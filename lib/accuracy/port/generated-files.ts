// Helpers for the quality tests: the committed output of every spec.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { ALL_SPECS } from "./specs";
import type { PortSpec } from "./spec";

export const ROOT = process.cwd();

export const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

/** Specs whose output is a source file with UI strings (not tests). */
export const I18N_SPECS: PortSpec[] = ALL_SPECS.filter((s) => s.i18n);

export function parse(rel: string): ts.SourceFile {
  return ts.createSourceFile(rel, read(rel), ts.ScriptTarget.Latest, true, rel.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

export const NON_TEST_SPECS = ALL_SPECS.filter((s) => !/\.test$/.test(s.name));
