"use client";

import {
  createContext,
  useCallback,
  useContext,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { ChevronDown } from "lucide-react";
import {
  isSectionOpen,
  parseOpenState,
  setAllSections,
  toggleSection,
  type OpenState,
} from "@/lib/ui/section-state";

type GroupContext = {
  isOpen: (id: string, defaultOpen: boolean) => boolean;
  toggle: (id: string, defaultOpen: boolean) => void;
};

const Group = createContext<GroupContext | null>(null);

const listeners = new Set<() => void>();
function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

/**
 * Holds the open/closed state of the CollapsibleSections inside it, saves it
 * in localStorage under `storageKey`, and shows Expand all / Collapse all.
 * `ids` lists every section in the group so those buttons know what to change.
 */
export function CollapsibleGroup({
  storageKey,
  ids,
  children,
}: {
  storageKey: string;
  ids: readonly string[];
  children: ReactNode;
}) {
  // The server snapshot is empty, so the first render matches the server and
  // the saved choices apply right after hydration.
  const raw = useSyncExternalStore(
    subscribe,
    () => window.localStorage.getItem(storageKey) ?? "",
    () => ""
  );
  const state = useMemo(() => parseOpenState(raw || null), [raw]);

  const write = useCallback(
    (next: OpenState) => {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Storage blocked: choices just last until reload.
      }
      listeners.forEach((l) => l());
    },
    [storageKey]
  );

  const ctx = useMemo<GroupContext>(
    () => ({
      isOpen: (id, def) => isSectionOpen(state, id, def),
      toggle: (id, def) => write(toggleSection(state, id, def)),
    }),
    [state, write]
  );

  return (
    <Group.Provider value={ctx}>
      {ids.length > 1 && (
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => write(setAllSections(state, ids, true))}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
          >
            Expand all
          </button>
          <button
            type="button"
            onClick={() => write(setAllSections(state, ids, false))}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
          >
            Collapse all
          </button>
        </div>
      )}
      {children}
    </Group.Provider>
  );
}

/**
 * A white card with a header button that shows or hides its content.
 * Inside a CollapsibleGroup the state is shared and saved; on its own it keeps
 * its own state. `actions` sit beside the toggle (not inside it) so they can
 * hold their own buttons.
 */
export function CollapsibleSection({
  id,
  title,
  subtitle,
  summary,
  icon,
  actions,
  defaultOpen = true,
  children,
}: {
  id: string;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Short facts shown in the header, visible while collapsed. */
  summary?: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const group = useContext(Group);
  const [localOpen, setLocalOpen] = useState(defaultOpen);
  const open = group ? group.isOpen(id, defaultOpen) : localOpen;
  const toggle = () => (group ? group.toggle(id, defaultOpen) : setLocalOpen((o) => !o));
  const uid = useId();
  const panelId = `${uid}-panel`;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className={`flex items-start gap-2 ${open ? "border-b border-slate-100" : ""}`}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={toggle}
          className="flex min-w-0 flex-1 items-start gap-3 px-5 py-4 text-left transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pd-red"
        >
          <ChevronDown
            size={18}
            aria-hidden="true"
            className={`mt-0.5 shrink-0 text-slate-400 transition-transform ${open ? "" : "-rotate-90"}`}
          />
          {icon}
          <span className="min-w-0 flex-1">
            <span className="block text-base font-semibold text-slate-900">{title}</span>
            {subtitle && <span className="mt-0.5 block text-sm font-normal text-slate-500">{subtitle}</span>}
            {summary && <span className="mt-1 block text-xs text-slate-500">{summary}</span>}
          </span>
        </button>
        {actions && <div className="flex shrink-0 items-center gap-1 py-3 pr-4">{actions}</div>}
      </div>
      <div id={panelId} hidden={!open} className="bg-slate-50/50 p-4 sm:p-5">
        {children}
      </div>
    </section>
  );
}
