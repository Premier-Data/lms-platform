// The viewer as the client shim needs it. Used by the server pages.
import type { Viewer } from "@/lib/accuracy/auth";
import type { PortViewer } from "./auth-user";

export function toPortViewer(viewer: Viewer | null): PortViewer | null {
  return viewer ? { id: viewer.userId, isAdmin: viewer.isAdmin, name: viewer.fullName } : null;
}