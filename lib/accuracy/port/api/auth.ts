// Shim for the dashboard api/auth: the role column of the Daily tab.
import { bt } from "../i18n-bridge";
import { apiJson } from "./http";

export type Role = "admin" | "super_admin" | "analyst" | "reviewer" | "ops" | "viewer";

export const ROLE_LABELS: Record<string, string> = {
  get admin() {
    return bt("shim.role_admin");
  },
  get super_admin() {
    return bt("shim.role_super_admin");
  },
  get analyst() {
    return bt("shim.role_learner");
  },
};

export interface UserAccount {
  username: string;
  role: Role;
}

export async function listUsers(): Promise<UserAccount[]> {
  const body = await apiJson<{ people: UserAccount[] }>("/api/admin/accuracy/people");
  return body.people;
}
