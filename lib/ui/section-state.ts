// Open/closed state for collapsible sections, persisted as JSON in localStorage.
export type OpenState = Record<string, boolean>;

/** Parse a stored value. Anything unreadable gives an empty state. */
export function parseOpenState(raw: string | null): OpenState {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: OpenState = {};
    for (const [k, val] of Object.entries(v)) {
      if (typeof val === "boolean") out[k] = val;
    }
    return out;
  } catch {
    return {};
  }
}

/** A section with no saved choice uses its default. */
export function isSectionOpen(state: OpenState, id: string, defaultOpen: boolean): boolean {
  return id in state ? state[id] : defaultOpen;
}

export function toggleSection(state: OpenState, id: string, defaultOpen: boolean): OpenState {
  return { ...state, [id]: !isSectionOpen(state, id, defaultOpen) };
}

/** Set every listed section open or closed. Saved choices for other ids are kept. */
export function setAllSections(state: OpenState, ids: readonly string[], open: boolean): OpenState {
  const next = { ...state };
  for (const id of ids) next[id] = open;
  return next;
}
