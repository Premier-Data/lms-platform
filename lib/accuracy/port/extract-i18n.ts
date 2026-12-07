// AST pass of the port pipeline: finds user-visible English strings, replaces them with
// translator calls and returns the extracted messages.
//
//   tx("key")  inside a React component (uppercase name, contains JSX). The pass inserts
//              `const tx = usePortT();` at the top of that component.
//   bt("key")  everywhere else. bt reads the translator registered by the provider.
import ts from "typescript";
import type { Edit } from "./import-rewrite";
import type { EnOverride, ExtractedEntry } from "./spec";

const ATTRS = new Set(["title", "placeholder", "aria-label", "alt", "label"]);
const PROP_NAMES = new Set(["label", "description"]);
const MESSAGE_CALLEE =
  /^(alert|confirm|window\.alert|window\.confirm|set[A-Z]\w*(Msg|Message|Err|Error|Notice|Status|Warning|Info))$/;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  middot: "\u00b7",
  mdash: "\u2014",
  ndash: "\u2013",
  hellip: "\u2026",
  times: "\u00d7",
  rarr: "\u2192",
  larr: "\u2190",
  bull: "\u2022",
  rsquo: "\u2019",
  lsquo: "\u2018",
  ldquo: "\u201c",
  rdquo: "\u201d",
  check: "\u2713",
  deg: "\u00b0",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, body: string) => {
    if (body[0] === "#") {
      const code = body[1].toLowerCase() === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return String.fromCodePoint(code);
    }
    const v = NAMED_ENTITIES[body.toLowerCase()];
    if (v === undefined) throw new Error(`unknown HTML entity ${m}`);
    return v;
  });
}

/** ICU escape for literal text: braces and angle brackets are quoted. */
export function escapeIcu(text: string): string {
  return text.replace(/[{}<]/g, (c) => `'${c}'`);
}

/** ICU escape of a message that may hold {pN} placeholders. */
export function escapeText(text: string): string {
  return text
    .split(/(\{p\d+\})/)
    .map((part) => (/^\{p\d+\}$/.test(part) ? part : escapeIcu(part)))
    .join("");
}

export function slugOf(text: string): string {
  const s = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40)
    .replace(/_+$/g, "");
  return s || "text";
}

const hasLetters = (s: string) => /\p{L}/u.test(s);

/** JSX whitespace semantics: lines are trimmed and joined with one space. */
export function jsxCore(raw: string): { lead: string; core: string; trail: string } {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw)!;
  const core = m[2]
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .join(" ");
  return { lead: m[1], core, trail: m[3] };
}

type FnNode =
  | ts.FunctionDeclaration
  | ts.FunctionExpression
  | ts.ArrowFunction
  | ts.MethodDeclaration;

function isFn(n: ts.Node): n is FnNode {
  return (
    ts.isFunctionDeclaration(n) ||
    ts.isFunctionExpression(n) ||
    ts.isArrowFunction(n) ||
    ts.isMethodDeclaration(n)
  );
}

function fnName(fn: FnNode): string | null {
  if ((ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn)) && fn.name) return fn.name.text;
  if (ts.isMethodDeclaration(fn) && ts.isIdentifier(fn.name)) return fn.name.text;
  let p: ts.Node | undefined = fn.parent;
  // memo(...), forwardRef(...) wrappers
  while (p && (ts.isCallExpression(p) || ts.isParenthesizedExpression(p) || ts.isAsExpression(p))) {
    p = p.parent;
  }
  if (p && ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
  return null;
}

const jsxCache = new WeakMap<ts.Node, boolean>();

function containsJsx(n: ts.Node): boolean {
  const hit = jsxCache.get(n);
  if (hit !== undefined) return hit;
  const r = scanJsx(n);
  jsxCache.set(n, r);
  return r;
}

function scanJsx(n: ts.Node): boolean {
  let found = false;
  const walk = (x: ts.Node) => {
    if (found) return;
    if (ts.isJsxElement(x) || ts.isJsxSelfClosingElement(x) || ts.isJsxFragment(x)) {
      found = true;
      return;
    }
    ts.forEachChild(x, walk);
  };
  walk(n);
  return found;
}

type Candidate = {
  node: ts.Node;
  /** Replaced range. */
  start: number;
  end: number;
  text: string;
  params: string[];
  wrap: "jsx" | "expr" | "getter";
  propName?: string;
  /** Leading and trailing whitespace kept around a JSX text. */
  lead?: string;
  trail?: string;
};

export type ExtractResult = {
  edits: Edit[];
  entries: ExtractedEntry[];
  usesTx: boolean;
  usesBt: boolean;
};

function stringText(
  n: ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateExpression,
  sf: ts.SourceFile
): { text: string; params: string[] } {
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
    return { text: n.text, params: [] };
  }
  const params: string[] = [];
  let text = n.head.text;
  n.templateSpans.forEach((span, i) => {
    params.push(span.expression.getText(sf));
    text += `{p${i}}` + span.literal.text;
  });
  return { text, params };
}

function isStringish(
  n: ts.Node
): n is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateExpression {
  return ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n);
}

/** Is this expression an operand that flows into JSX output (child or an allowed attribute)? */
function inDisplayPosition(node: ts.Node): boolean {
  let child: ts.Node = node;
  let p: ts.Node | undefined = node.parent;
  while (p) {
    if (ts.isParenthesizedExpression(p) || ts.isAsExpression(p)) {
      child = p;
      p = p.parent;
      continue;
    }
    if (ts.isConditionalExpression(p)) {
      if (p.condition === child) return false;
      child = p;
      p = p.parent;
      continue;
    }
    if (ts.isBinaryExpression(p)) {
      const op = p.operatorToken.kind;
      const ok =
        op === ts.SyntaxKind.BarBarToken ||
        op === ts.SyntaxKind.QuestionQuestionToken ||
        (op === ts.SyntaxKind.AmpersandAmpersandToken && p.right === child);
      if (!ok) return false;
      child = p;
      p = p.parent;
      continue;
    }
    if (ts.isCallExpression(p) || ts.isNewExpression(p)) {
      // Text handed to alert/confirm, a message setter, or an Error that the page may show.
      if (!p.arguments?.some((a) => a === child)) return false;
      const callee = p.expression.getText();
      return ts.isNewExpression(p) ? callee === "Error" : MESSAGE_CALLEE.test(callee);
    }
    if (ts.isJsxExpression(p)) {
      const pp = p.parent;
      if (ts.isJsxElement(pp) || ts.isJsxFragment(pp)) return true;
      if (ts.isJsxAttribute(pp)) return ATTRS.has(pp.name.getText());
      return false;
    }
    return false;
  }
  return false;
}

function enclosingFunctions(node: ts.Node): FnNode[] {
  const out: FnNode[] = [];
  let p: ts.Node | undefined = node.parent;
  while (p) {
    if (isFn(p)) out.push(p);
    p = p.parent;
  }
  return out;
}

export type ExtractOptions = {
  fileKey: string;
  extractReturnsIn?: string[];
  enOverrides?: EnOverride[];
};

export function extractI18n(sf: ts.SourceFile, opts: ExtractOptions): ExtractResult {
  const cands: Candidate[] = [];
  const returnsIn = new Set(opts.extractReturnsIn ?? []);
  const seenReturnFns = new Set<string>();
  const taken = new Set<ts.Node>();

  const addString = (
    node: ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateExpression,
    wrap: Candidate["wrap"],
    extra: Partial<Candidate> = {}
  ) => {
    const { text, params } = stringText(node, sf);
    if (!hasLetters(text.replace(/\{p\d+\}/g, ""))) return;
    cands.push({
      node,
      start: node.getStart(sf),
      end: node.getEnd(),
      text,
      params,
      wrap,
      ...extra,
    });
    taken.add(node);
  };

  const visit = (n: ts.Node) => {
    // Return statements of named functions.
    if (ts.isReturnStatement(n) && n.expression && isStringish(n.expression)) {
      const fns = enclosingFunctions(n);
      const name = fns[0] ? fnName(fns[0]) : null;
      if (name && returnsIn.has(name)) {
        seenReturnFns.add(name);
        addString(n.expression, "expr");
      }
    }
    if (ts.isJsxText(n)) {
      const { lead, core, trail } = jsxCore(sf.text.slice(n.pos, n.end));
      if (core && hasLetters(core)) {
        cands.push({
          node: n,
          start: n.pos,
          end: n.end,
          text: decodeEntities(core),
          params: [],
          wrap: "jsx",
          lead,
          trail,
        });
      }
    } else if (ts.isJsxAttribute(n) && n.initializer && ts.isStringLiteral(n.initializer)) {
      if (ATTRS.has(n.name.getText())) addString(n.initializer, "jsx");
    } else if (isStringish(n) && !taken.has(n)) {
      if (inDisplayPosition(n)) {
        addString(n, "expr");
      } else if (
        ts.isPropertyAssignment(n.parent) &&
        n.parent.initializer === n &&
        (ts.isIdentifier(n.parent.name) || ts.isStringLiteral(n.parent.name)) &&
        PROP_NAMES.has(n.parent.name.text) &&
        !ts.isTemplateExpression(n)
      ) {
        addString(n, "getter", { propName: n.parent.name.text });
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);

  for (const name of returnsIn) {
    if (!seenReturnFns.has(name)) {
      throw new Error(`extractReturnsIn: function "${name}" has no string return in ${opts.fileKey}`);
    }
  }

  cands.sort((a, b) => a.start - b.start);

  // Keys, accessor choice, overrides.
  const entries: ExtractedEntry[] = [];
  const slugCount = new Map<string, number>();
  const textCount = new Map<string, number>();
  const components = new Map<ts.Node, FnNode>();
  const edits: Edit[] = [];
  let usesTx = false;
  let usesBt = false;

  for (const c of cands) {
    const occ = (textCount.get(c.text) ?? 0) + 1;
    textCount.set(c.text, occ);
    const ov = (opts.enOverrides ?? []).find(
      (o) => o.file === opts.fileKey && o.sourceText === c.text && o.occurrence === occ
    );
    const slug = slugOf(c.text);
    const n = (slugCount.get(slug) ?? 0) + 1;
    slugCount.set(slug, n);
    const key = `${opts.fileKey}.${n === 1 ? slug : `${slug}_${n}`}`;

    // Accessor
    const fns = enclosingFunctions(c.node);
    let comp: FnNode | null = null;
    for (const fn of fns) {
      const name = fnName(fn);
      if (name && /^[A-Z]/.test(name) && containsJsx(fn)) {
        comp = fn;
        break;
      }
    }
    let acc: "tx" | "bt";
    if (c.wrap === "getter") {
      acc = "bt";
      if (comp) acc = "tx";
      if (fns.length === 0) acc = "bt";
    } else acc = comp ? "tx" : "bt";
    if (acc === "bt" && fns.length === 0 && c.wrap !== "getter") {
      throw new Error(`bt() used at import time for "${c.text}" in ${opts.fileKey}`);
    }
    if (acc === "tx" && comp) components.set(comp, comp);
    if (acc === "tx") usesTx = true;
    else usesBt = true;

    const args = c.params.length
      ? `, { ${c.params.map((p, i) => `p${i}: ${p}`).join(", ")} }`
      : "";
    const call = `${acc}(${JSON.stringify(key)}${args})`;
    let replacement: string;
    if (c.wrap === "jsx") replacement = `${c.lead ?? ""}{${call}}${c.trail ?? ""}`;
    else if (c.wrap === "getter") replacement = call;
    else replacement = call;

    if (c.wrap === "getter") {
      // `label: "X"` becomes `get label() { return bt("k"); }` at module level, `label: tx("k")` inside a function.
      const prop = c.node.parent as ts.PropertyAssignment;
      if (acc === "bt" && fns.length === 0) {
        edits.push({
          start: prop.getStart(sf),
          end: prop.getEnd(),
          text: `get ${c.propName}() { return ${call}; }`,
        });
      } else {
        edits.push({ start: c.start, end: c.end, text: replacement });
      }
    } else if (c.node.kind === ts.SyntaxKind.JsxText) {
      edits.push({ start: c.start, end: c.end, text: replacement });
    } else if (ts.isJsxAttribute(c.node.parent)) {
      edits.push({ start: c.start, end: c.end, text: `{${call}}` });
    } else {
      edits.push({ start: c.start, end: c.end, text: replacement });
    }

    entries.push({
      key,
      sourceText: c.text,
      en: ov ? ov.en : escapeText(c.text),
      vi: ov ? ov.vi : undefined,
      params: c.params,
      overridden: !!ov,
    });
  }

  for (const o of opts.enOverrides ?? []) {
    if (o.file !== opts.fileKey) continue;
    const found = entries.filter((e) => e.sourceText === o.sourceText);
    if (found.length < o.occurrence) {
      throw new Error(
        `enOverride "${o.sourceText}" occurrence ${o.occurrence} no longer resolves in ${opts.fileKey}`
      );
    }
  }

  // `const tx = usePortT();` at the top of each component that uses it.
  for (const comp of components.values()) {
    if (!comp.body || !ts.isBlock(comp.body)) {
      throw new Error(`component ${fnName(comp)} in ${opts.fileKey} has an expression body`);
    }
    edits.push({
      start: comp.body.getStart(sf) + 1,
      end: comp.body.getStart(sf) + 1,
      text: "\n  const tx = usePortT();",
    });
  }

  return { edits, entries, usesTx, usesBt };
}
