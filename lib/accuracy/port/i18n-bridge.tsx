"use client";
// Translator access for generated code.
//   usePortT()  hook, used at the top of a component (the pass inserts it)
//   bt(key)     reads the last registered translator, valid anywhere that runs during render
import { useMemo } from "react";
import { useTranslations } from "next-intl";

export type Translator = (key: string, values?: Record<string, unknown>) => string;

let registered: Translator | null = null;

export function registerTranslator(fn: Translator | null): void {
  registered = fn;
}

export function usePortT(): Translator {
  const t = useTranslations("accuracyCompare");
  const fn = useMemo<Translator>(
    () => (key, values) => t(key as never, values as never) as string,
    [t]
  );
  // Registered while rendering, before the children, so bt() works anywhere below.
  registerTranslator(fn);
  return fn;
}

export function bt(key: string, values?: Record<string, unknown>): string {
  if (!registered) {
    if (process.env.NODE_ENV !== "production") console.error(`bt("${key}") called before a translator was registered`);
    return key;
  }
  return registered(key, values);
}

/** Like bt, with English text for places that can run before any component rendered (tests, stubs). */
export function btOr(key: string, fallback: string, values?: Record<string, unknown>): string {
  return registered ? registered(key, values) : fallback;
}