// Replacement for serializeInstancesToJson of the dashboard's json-adapter (named-symbol redirect).
// The text is the page's own edited list, marked `__lms_edited`. It is never sent to the server:
// propagateMasterCorrection turns the difference to the stored master into edits.
import { instancesToNativeStatEvents } from "@/lib/accuracy/compare/json-adapter";
import type { Instance } from "@/lib/accuracy/compare/xml-compare";
import { btOr } from "../i18n-bridge";
import { currentEntry, storedMasterInstances } from "../registry";

type Code = { statTypeCode: string; statTypeName: string };

/**
 * Native events for the list, with the stored stat code and name. An instance whose stat is
 * unchanged keeps the code of its stored event. A changed or new stat takes its code from the
 * catalog of the check's files, and a stat with no code throws.
 */
export function nativeEventsWithCodes(list: Instance[]) {
  const entry = currentEntry();
  const storedCode = new Map<string, Code>();
  const storedStat = new Map<string, string>();
  if (entry) {
    try {
      const p = JSON.parse(entry.masterJson) as {
        allStatistics?: { uid?: unknown; statTypeCode?: string; statTypeName?: string }[];
      };
      for (const ev of p.allStatistics ?? []) {
        if (ev.uid !== undefined && ev.uid !== null && ev.statTypeCode) {
          storedCode.set(String(ev.uid), {
            statTypeCode: ev.statTypeCode,
            statTypeName: ev.statTypeName ?? ev.statTypeCode,
          });
        }
      }
    } catch {
      /* the registry only holds text that parsed before */
    }
    for (const inst of storedMasterInstances(entry)) storedStat.set(inst.id, inst.stat);
  }
  return instancesToNativeStatEvents(list).map((ev, i) => {
    const inst = list[i];
    const unchanged = storedStat.get(String(inst.id)) === inst.stat;
    const code =
      (unchanged ? storedCode.get(String(inst.id)) : undefined) ??
      entry?.statCatalog.get(inst.stat.trim().toLowerCase());
    if (!code) {
      throw new Error(btOr("shim.no_stat_code", "This stat has no code in this check's files") + `: ${inst.stat}`);
    }
    return { ...ev, statTypeCode: code.statTypeCode, statTypeName: code.statTypeName };
  });
}

export function serializeInstancesToJson(list: Instance[]): string {
  return JSON.stringify({ __lms_edited: true, allStatistics: nativeEventsWithCodes(list) }, null, 2);
}
