"use client";
// Shim for the dashboard's useAuth. The two ported pages read only these fields.
import { createContext, useContext } from "react";
import { toAuthUser, type AuthUser, type PortViewer } from "./auth-user";

export type { AuthUser, PortViewer } from "./auth-user";

export const PortViewerContext = createContext<PortViewer | null>(null);

export function useAuth(): { user: AuthUser | null; ready: true } {
  const viewer = useContext(PortViewerContext);
  return { user: toAuthUser(viewer), ready: true };
}
