// Turns the difference between the stored master and the page's edited list into edits.
// Pure. Both lists are read from text (the stored file, and the shim's own serialized list),
// so a row the user did not touch never appears here and never loses a stat code.
import { instancesToNativeStatEvents } from "@/lib/accuracy/compare/json-adapter";
import type { Instance } from "@/lib/accuracy/compare/xml-compare";
import { PLAYER_PREFIX, type AddedEvent, type EventFix, type MasterEdits } from "@/lib/accuracy/master-merge";

export type CatalogMap = Map<string, { statTypeCode: string; statTypeName: string }>;

/** The player name without the `#n. ` prefix the edit modal builds. */
export function stripPlayerPrefix(raw: string | null | undefined): string {
  return (raw ?? "").trim().replace(PLAYER_PREFIX, "").trim();
}

const same = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

export class NoStatCodeError extends Error {
  stat: string;
  constructor(stat: string) {
    super(`This stat has no code in this check's files: ${stat}`);
    this.stat = stat;
  }
}

function codeFor(stat: string, catalog: CatalogMap) {
  const c = catalog.get(stat.trim().toLowerCase());
  if (!c) throw new NoStatCodeError(stat);
  return c;
}

export function computeMasterEdits(base: Instance[], edited: Instance[], catalog: CatalogMap): MasterEdits {
  const baseById = new Map(base.map((i) => [i.id, i]));
  const editedById = new Map(edited.map((i) => [i.id, i]));
  const removed = base.filter((i) => !editedById.has(i.id)).map((i) => i.id);
  const fixed: EventFix[] = [];
  const added: AddedEvent[] = [];
  for (const inst of edited) {
    const old = baseById.get(inst.id);
    if (!old) {
      const code = codeFor(inst.stat, catalog);
      // endRelativeTime is left out: the stored master keeps its shape, and its window comes from
      // the master's marker or download-pair rule, like every other stored event.
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { endRelativeTime, ...native } = instancesToNativeStatEvents([inst])[0];
      added.push({
        ...native,
        uid: inst.id,
        statTypeCode: code.statTypeCode,
        statTypeName: code.statTypeName,
        playerName: stripPlayerPrefix(inst.playerRaw),
        playerNumber: inst.playerNumber,
        relativeTime: inst.start,
      });
      continue;
    }
    const fix: EventFix = { uid: inst.id };
    let changed = false;
    if (!same(inst.stat, old.stat)) {
      const code = codeFor(inst.stat, catalog);
      fix.statTypeCode = code.statTypeCode;
      fix.statTypeName = code.statTypeName;
      changed = true;
    }
    const name = stripPlayerPrefix(inst.playerRaw);
    if (name !== stripPlayerPrefix(old.playerRaw)) {
      fix.playerName = name;
      changed = true;
    }
    if ((inst.playerNumber ?? null) !== (old.playerNumber ?? null)) {
      fix.playerNumber = inst.playerNumber ?? null;
      changed = true;
    }
    if (!same(inst.team, old.team)) {
      fix.teamName = inst.team;
      changed = true;
    }
    if (Math.abs(inst.start - old.start) > 1e-9) {
      fix.relativeTime = inst.start;
      changed = true;
    }
    if (changed) fixed.push(fix);
  }
  return { fixed, removed, added };
}
