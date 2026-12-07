// Pure part of the useAuth shim.
export type PortViewer = {
  id: string;
  isAdmin: boolean;
  /** pickDisplayName of the viewer, the same string the server puts in analyst_name. */
  name: string;
};

export type AuthUser = {
  id: string;
  role: "admin" | "super_admin" | "analyst";
  username: string;
  analyst_name: string;
};

/**
 * username and analyst_name are the viewer's display name. The compare page tests that
 * analyst_name equals the attempt's learner name, which is an ownership test because a learner
 * can only open their own attempts and the server uses the same display-name function.
 */
export function toAuthUser(viewer: PortViewer | null): AuthUser | null {
  if (!viewer) return null;
  return {
    id: viewer.id,
    role: viewer.isAdmin ? "admin" : "analyst",
    username: viewer.name,
    analyst_name: viewer.name,
  };
}
