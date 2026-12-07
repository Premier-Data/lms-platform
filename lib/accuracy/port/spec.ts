// Types for the port pipeline (see portFile in ./port-file.ts).

/** One exact-string patch. The pipeline requires exactly `count` matches. */
export type Patch = {
  id: string;
  find: string;
  replace: string;
  /** Default 1. */
  count?: number;
  reason: string;
};

/**
 * Overrides the English and Vietnamese text of one extracted string.
 * `file` is the ported-file name (the spec name), `occurrence` is the 1-based
 * position of the string among extracted strings with the same source text in
 * that file, in source order.
 */
export type EnOverride = {
  file: string;
  sourceText: string;
  occurrence: number;
  en: string;
  vi: string;
};

export type SymbolRedirect = { from: string; name: string; to: string };

export type PortSpec = {
  /** Ported file name without extension. Also the key segment accuracyCompare.<name>.<slug>. */
  name: string;
  /** Path relative to the dashboard folder (reporting-ui). */
  source: string;
  /** Path relative to the LMS root. */
  target: string;
  /** Extract UI strings into messages (default false). */
  i18n?: boolean;
  /** Add `/* eslint-disable *\/` after the header (generated React and TS code). Default true. */
  eslintDisable?: boolean;
  patches?: Patch[];
  /** Import lines added after the directive prologue. */
  addImports?: string[];
  /** Relative specifier as written in the source to the LMS module specifier. */
  relativeMap?: Record<string, string>;
  /** Relative specifiers that stay as they are (the target is ported next to this file). */
  keepRelative?: string[];
  symbolRedirects?: SymbolRedirect[];
  /** Names of functions whose `return "literal"` statements are extracted (accessor bt). */
  extractReturnsIn?: string[];
  enOverrides?: EnOverride[];
};

export type ExtractedEntry = {
  /** Key relative to the accuracyCompare namespace, `<name>.<slug>`. */
  key: string;
  /** Source text exactly as extracted (before ICU escaping). */
  sourceText: string;
  /** English message (ICU escaped, with {p0} placeholders). */
  en: string;
  vi?: string;
  params: string[];
  overridden: boolean;
};

export type PortResult = {
  code: string;
  entries: ExtractedEntry[];
  /** Number of matches of every patch. */
  patchCounts: Record<string, number>;
  /** Names of the string accessors the output uses. */
  usesTx: boolean;
  usesBt: boolean;
};

export const MESSAGE_NAMESPACE = "accuracyCompare";
