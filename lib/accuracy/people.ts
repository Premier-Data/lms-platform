// People list for the Daily tab: display name and role. Server only (admin client).
import type { SupabaseClient } from "@supabase/supabase-js";
import { displayNameMap } from "./display-name";

export type Person = { username: string; role: "admin" | "super_admin" | "analyst" };

export function roleOf(roles: string[]): Person["role"] {
  if (roles.includes("super_admin")) return "super_admin";
  if (roles.includes("admin")) return "admin";
  return "analyst";
}

export async function loadPeople(admin: SupabaseClient): Promise<Person[]> {
  const [{ data: profiles }, { data: roles }] = await Promise.all([
    admin.from("profiles").select("id").limit(5000),
    admin.from("user_roles").select("user_id, role"),
  ]);
  const ids = ((profiles ?? []) as { id: string }[]).map((p) => p.id);
  const byUser = new Map<string, string[]>();
  for (const r of (roles ?? []) as { user_id: string; role: string }[]) {
    byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r.role]);
  }
  const names = await displayNameMap(admin, ids);
  return ids.map((id) => ({ username: names.get(id) ?? "", role: roleOf(byUser.get(id) ?? []) })).filter((p) => p.username);
}
