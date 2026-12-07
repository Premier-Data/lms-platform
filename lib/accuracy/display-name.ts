// One function for every learner name shown in the accuracy pages, so the name on a
// comparison row, in the disputes list and in useAuth() is always the same string.
import type { SupabaseClient } from "@supabase/supabase-js";

export function pickDisplayName(input: {
  fullName?: string | null;
  email?: string | null;
  userId: string;
}): string {
  const full = input.fullName?.trim();
  if (full) return full;
  const email = input.email?.trim();
  if (email) return email;
  return `Learner ${input.userId.slice(0, 8)}`;
}

/** At or below this many ids the email is read per id, above it with listUsers. */
export const PER_ID_LOOKUP_MAX = 50;

type AdminUser = { id: string; email?: string | null };

async function listAllUsers(admin: SupabaseClient): Promise<AdminUser[]> {
  const out: AdminUser[] = [];
  const perPage = 1000;
  for (let page = 1; page < 100; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error || !data) break;
    out.push(...data.users);
    if (data.users.length < perPage) break;
  }
  return out;
}

/** userId to display name, for the given ids. Never returns an empty name. */
export async function displayNameMap(
  admin: SupabaseClient,
  userIds: string[]
): Promise<Map<string, string>> {
  const ids = [...new Set(userIds.filter(Boolean))];
  const out = new Map<string, string>();
  if (ids.length === 0) return out;

  const names = new Map<string, string | null>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await admin
      .from("profiles")
      .select("id, full_name")
      .in("id", ids.slice(i, i + 200));
    for (const p of (data ?? []) as { id: string; full_name: string | null }[]) {
      names.set(p.id, p.full_name);
    }
  }

  const emails = new Map<string, string | null>();
  const needEmail = ids.filter((id) => !names.get(id)?.trim());
  if (needEmail.length > 0) {
    if (ids.length <= PER_ID_LOOKUP_MAX) {
      await Promise.all(
        needEmail.map(async (id) => {
          try {
            const { data, error } = await admin.auth.admin.getUserById(id);
            if (error) throw error;
            emails.set(id, data?.user?.email ?? null);
          } catch (e) {
            console.warn("display name email lookup failed", id, e);
          }
        })
      );
    } else {
      for (const u of await listAllUsers(admin)) emails.set(u.id, u.email ?? null);
    }
  }

  for (const id of ids) {
    out.set(id, pickDisplayName({ fullName: names.get(id), email: emails.get(id), userId: id }));
  }
  return out;
}
