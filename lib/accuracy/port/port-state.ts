// The live PORT object of the ported pages, without React. A plain object with getters over
// module state, so ported code (and patches) can read it anywhere. The registry updates it when
// a check is loaded or the master is saved, and the page re-renders through its own state.

export type PortState = {
  checkNo: number | null;
  scope: { kind: "all" | "specific"; templateName: string | null; statCodes: string[] };
  masterVersion: number | null;
  stale: boolean;
  legacy: boolean;
  storedAccuracy: number | null;
  anchored: boolean;
  masterSaved: boolean;
  isAdmin: boolean;
};

const initial = (): PortState => ({
  checkNo: null,
  scope: { kind: "all", templateName: null, statCodes: [] },
  masterVersion: null,
  stale: false,
  legacy: false,
  storedAccuracy: null,
  anchored: true,
  masterSaved: false,
  isAdmin: false,
});

let state: PortState = initial();

export function getPortState(): PortState {
  return state;
}

export function setPortState(patch: Partial<PortState>): void {
  state = { ...state, ...patch };
}

export function resetPortState(): void {
  state = initial();
}

export const PORT = {
  /** The upload row and the save bar are hidden: attempts come from the Grade page. */
  readOnlySource: true,
  get disputesEnabled(): boolean {
    return state.anchored && state.checkNo != null;
  },
  get checkNo() {
    return state.checkNo;
  },
  get scope() {
    return state.scope;
  },
  get masterVersion() {
    return state.masterVersion;
  },
  get stale() {
    return state.stale;
  },
  get legacy() {
    return state.legacy;
  },
  get storedAccuracy() {
    return state.storedAccuracy;
  },
  get anchored() {
    return state.anchored;
  },
  get masterSaved() {
    return state.masterSaved;
  },
  get isAdmin() {
    return state.isAdmin;
  },
};

