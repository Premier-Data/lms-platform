import { describe, expect, it } from "vitest";
import { escapeIcu, escapeText, jsxCore, slugOf } from "./extract-i18n";
import { portFile } from "./port-file";
import type { PortSpec } from "./spec";

const spec = (over: Partial<PortSpec> = {}): PortSpec => ({
  name: "Fx",
  source: "app/x/page.tsx",
  target: "components/Fx.tsx",
  i18n: true,
  ...over,
});

describe("accessor choice", () => {
  it("uses tx inside a component and inserts usePortT once at the top of its body", () => {
    const out = portFile(
      `export default function Panel() {\n  return <div title="Close it">Hello there{cond ? "Yes please" : "No thanks"}</div>;\n}\n`,
      spec()
    );
    expect(out.code).toContain("const tx = usePortT();");
    expect(out.code.match(/usePortT\(\)/g)).toHaveLength(1);
    expect(out.code).toContain('title={tx("Fx.close_it")}');
    expect(out.code).toContain('{tx("Fx.hello_there")}');
    expect(out.code).toContain('tx("Fx.yes_please")');
    expect(out.code).toContain('import { usePortT } from "@/lib/accuracy/port/i18n-bridge";');
    expect(out.usesBt).toBe(false);
  });

  it("a handler inside a component uses the component's tx through the closure", () => {
    const out = portFile(
      `export function Panel() {\n  const go = () => alert("Could not save.");\n  return <button onClick={go}>Save</button>;\n}\n`,
      spec()
    );
    expect(out.code).toContain('alert(tx("Fx.could_not_save"))');
    expect(out.code.match(/usePortT\(\)/g)).toHaveLength(1);
  });

  it("uses bt in a lowercase function that is not nested in a component", () => {
    const out = portFile(`export function label(n: number) {\n  return n ? setNoticeMsg("Saved it") : null;\n}\nfunction setNoticeMsg(_s: string) { return null; }\n`, spec());
    expect(out.code).toContain('setNoticeMsg(bt("Fx.saved_it"))');
    expect(out.code).not.toContain("usePortT");
    expect(out.usesTx).toBe(false);
  });

  it("module-level label properties become getters over bt", () => {
    const out = portFile(`const OPTIONS = [{ id: "a", label: "Alpha beta" }];\nexport default function C() { return <p>{OPTIONS.length}</p>; }\n`, spec());
    expect(out.code).toContain('get label() { return bt("Fx.alpha_beta"); }');
  });

  it("throws when bt would run at import time", () => {
    expect(() => portFile(`const x = foo(new Error("Import time text"));\n`, spec())).toThrow(/import time/);
  });
});

describe("templates, entities and ICU", () => {
  it("template substitutions become ICU arguments", () => {
    const out = portFile(
      "export default function C({ n }: { n: number }) { return <p title={`You have ${n} checks${n === 1 ? \"\" : \"s\"} left`}>x</p>; }\n",
      spec()
    );
    expect(out.code).toContain('tx("Fx.you_have_p0_checks_p1_left", { p0: n, p1: n === 1 ? "" : "s" })');
    expect(out.entries[0].en).toBe("You have {p0} checks{p1} left");
  });

  it("decodes entities and collapses JSX whitespace", () => {
    expect(jsxCore("\n   Fix a  &amp;\n   merge  ").core).toBe("Fix a  &amp; merge");
    const out = portFile(`export default function C() { return <p>Fish &amp; chips&nbsp;now</p>; }\n`, spec());
    expect(out.entries[0].sourceText).toBe("Fish & chips\u00a0now");
  });

  it("escapes braces and angle brackets but not placeholders", () => {
    expect(escapeIcu("a {b} <c>")).toBe("a '{'b'}' '<'c>");
    expect(escapeText("x {p0} {y}")).toBe("x {p0} '{'y'}'");
  });

  it("slugs are lower case, capped at 40 and numbered on collision", () => {
    expect(slugOf("Hello, World!")).toBe("hello_world");
    expect(slugOf("a".repeat(60)).length).toBe(40);
    expect(slugOf("???")).toBe("text");
    const out = portFile(`export default function C() { return <div><p>Same</p><p>Same</p></div>; }\n`, spec());
    expect(out.entries.map((e) => e.key)).toEqual(["Fx.same", "Fx.same_2"]);
  });

  it("skips strings with no letters and class names", () => {
    const out = portFile(`export default function C() { return <p className="mt-2 text-sm" title="12:30">...</p>; }\n`, spec());
    expect(out.entries).toHaveLength(0);
  });
});

describe("extractReturnsIn", () => {
  const src = `export function statusLabel(s: string): string {
  switch (s) {
    case "a":
      return "First one";
    case "b":
      return "Second one";
    default:
      return "Third one";
  }
}
export default function C() { return <button>First one</button>; }
`;
  it("extracts the returns of the named function in source order, before the JSX that follows", () => {
    const out = portFile(src, spec({ extractReturnsIn: ["statusLabel"] }));
    expect(out.entries.map((e) => e.key)).toEqual(["Fx.first_one", "Fx.second_one", "Fx.third_one", "Fx.first_one_2"]);
    expect(out.code).toContain('return bt("Fx.first_one");');
    expect(out.code).toContain('{tx("Fx.first_one_2")}');
  });
  it("fails loudly when the named function is gone", () => {
    expect(() => portFile(src, spec({ extractReturnsIn: ["renamedLabel"] }))).toThrow(/renamedLabel/);
  });
});

describe("enOverrides", () => {
  const src = `export function statusLabel(s: string) {
  if (s) return "Analyst correct";
  return "Open";
}
export default function C() { return <button>Analyst correct</button>; }
`;
  it("resolves an override by occurrence and carries en and vi", () => {
    const out = portFile(
      src,
      spec({
        extractReturnsIn: ["statusLabel"],
        enOverrides: [
          { file: "Fx", sourceText: "Analyst correct", occurrence: 2, en: "Accept (analyst correct)", vi: "Chấp nhận" },
        ],
      })
    );
    const hit = out.entries.filter((e) => e.sourceText === "Analyst correct");
    expect(hit).toHaveLength(2);
    expect(hit[0].overridden).toBe(false);
    expect(hit[1]).toMatchObject({ overridden: true, en: "Accept (analyst correct)", vi: "Chấp nhận" });
  });
  it("fails when an override no longer resolves", () => {
    expect(() =>
      portFile(src, spec({ enOverrides: [{ file: "Fx", sourceText: "Master correct", occurrence: 1, en: "x", vi: "y" }] }))
    ).toThrow(/no longer resolves/);
  });
});
