// One viewer check for the accuracy comparison, history and dispute routes.
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { pickDisplayName } from "./display-name";

export type Viewer = {
  userId: string;
  isAdmin: boolean;
  fullName: string;
  email: string | null;
};

/** The signed-in user with role and display name, or null without a session. */
export async function getViewer(): Promise<Viewer | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const [{ data: roles }, { data: profile }] = await Promise.all([
    supabase.from("user_roles").select("role").eq("user_id", user.id),
    supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
  ]);
  const isAdmin =
    (roles as { role: string }[] | null)?.some((r) => r.role === "admin" || r.role === "super_admin") ??
    false;
  return {
    userId: user.id,
    isAdmin,
    email: user.email ?? null,
    fullName: pickDisplayName({
      fullName: (profile as { full_name: string | null } | null)?.full_name,
      email: user.email,
      userId: user.id,
    }),
  };
}

export function unauthorized() {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

export function forbidden() {
  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

/** Admin or super_admin viewer, or the 401/403 response to return. */
export async function requireAdmin(): Promise<{ viewer: Viewer } | { response: NextResponse }> {
  const viewer = await getViewer();
  if (!viewer) return { response: unauthorized() };
  if (!viewer.isAdmin) return { response: forbidden() };
  return { viewer };
}
