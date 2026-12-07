// Dispute notifications. The notifications table has no locale column and the user's language is a
// browser cookie, so the stored text is "<English> / <Tiếng Việt>" from the accuracyNotify messages.
// The text is built from templates plus the learner's name, never from free text the user typed.
import type { SupabaseClient } from "@supabase/supabase-js";
import en from "@/messages/en.json";
import vi from "@/messages/vi.json";
import { createNotifications, type NotificationResult } from "@/lib/create-notification";

export type NotifyKind = "raised" | "accepted" | "rejected" | "comment";

type Tree = Record<string, unknown>;

function template(messages: unknown, key: string): string {
  const ns = (messages as Tree).accuracyNotify as Record<string, string> | undefined;
  return ns?.[key] ?? key;
}

function fill(text: string, params: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? ""));
}

export function notificationText(
  kind: NotifyKind,
  params: Record<string, string | number>
): { title: string; message: string } {
  const both = (key: string) => `${fill(template(en, key), params)} / ${fill(template(vi, key), params)}`;
  return { title: both(`${kind}Title`), message: both(`${kind}Message`) };
}

export type Notifier = (
  rows: { userId: string; title: string; message: string; link?: string | null }[]
) => Promise<NotificationResult>;

export const defaultNotifier: Notifier = createNotifications;

/** Sends and logs a warning on failure. Never throws and never fails the request. */
export async function sendNotifications(
  notify: Notifier,
  rows: { userId: string; title: string; message: string; link?: string | null }[]
): Promise<void> {
  if (rows.length === 0) return;
  try {
    const r = await notify(rows);
    if (!r.ok) console.warn("dispute notification failed", r.error);
  } catch (e) {
    console.warn("dispute notification failed", e);
  }
}

export async function adminUserIds(admin: SupabaseClient): Promise<string[]> {
  const { data } = await admin.from("user_roles").select("user_id, role");
  return [
    ...new Set(
      ((data ?? []) as { user_id: string; role: string }[])
        .filter((r) => r.role === "admin" || r.role === "super_admin")
        .map((r) => r.user_id)
    ),
  ];
}
