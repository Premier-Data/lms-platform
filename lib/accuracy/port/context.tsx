"use client";
// React side of the ported pages' context: the provider and the scope banner.
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { PortViewerContext, type PortViewer } from "./auth";
import { usePortT } from "./i18n-bridge";
import { getPortState, setPortState } from "./port-state";
import { regradeCurrentAttempt } from "./registry";

export { PORT } from "./port-state";

/** Provides the viewer to useAuth and registers the translator before the children render. */
export function PortProvider({ viewer, children }: { viewer: PortViewer | null; children: ReactNode }) {
  usePortT();
  // Set during render so the shims see the viewer before the first request is made.
  setPortState({ isAdmin: viewer?.isAdmin ?? false });
  return <PortViewerContext.Provider value={viewer}>{children}</PortViewerContext.Provider>;
}

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

/** Scope chip, master version, stale flag, legacy and unanchored notices. */
export function PortScopeBanner() {
  const t = useTranslations("accuracyCompare");
  const state = getPortState();
  if (state.checkNo == null) return null;
  const scope = state.scope;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 text-xs" data-testid="port-scope-banner">
      <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700">
        {scope.kind === "specific"
          ? t("banner.scopeStats", { count: scope.statCodes.length, template: scope.templateName ?? "" })
          : t("banner.scopeAll")}
      </span>
      {state.masterVersion != null && (
        <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-slate-600">
          {t("banner.masterVersion", { version: state.masterVersion })}
        </span>
      )}
      {state.isAdmin && state.stale && (
        <span className="inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-amber-800">
          {t("banner.stale")}
          <button
            type="button"
            className="rounded border border-amber-400 bg-white px-1.5 py-0.5 font-semibold hover:bg-amber-100"
            onClick={() => {
              regradeCurrentAttempt()
                .then(() => window.location.reload())
                .catch((e) => alert(e instanceof Error ? e.message : String(e)));
            }}
          >
            {t("banner.regrade")}
          </button>
        </span>
      )}
      {state.legacy && state.storedAccuracy != null && (
        <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-600">
          {t("banner.legacy", { stored: pct(state.storedAccuracy) })}
        </span>
      )}
      {!state.anchored && (
        <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-amber-800">
          {t("banner.unanchored")}
        </span>
      )}
    </div>
  );
}
