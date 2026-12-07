import { createAdminClient } from "@/lib/supabase/admin";

type NotificationInput = {
  userId: string;
  title: string;
  message: string;
  link?: string | null;
};

export type NotificationResult = { ok: boolean; error?: string };

// Writes in-app notifications for one or more users via the service-role
// client (bypasses RLS). Call this from admin actions like allocating a
// course or sending a reminder. It never throws: callers that care check `ok`.
export async function createNotifications(
  notifications: NotificationInput[]
): Promise<NotificationResult> {
  if (notifications.length === 0) return { ok: true };
  try {
    const admin = createAdminClient();
    const rows = notifications.map((n) => ({
      user_id: n.userId,
      title: n.title,
      message: n.message,
      link: n.link ?? null,
    }));
    const { error } = await admin.from("notifications").insert(rows);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
