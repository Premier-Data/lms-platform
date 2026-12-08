import { redirect } from "next/navigation";
import { getTranslations, getLocale } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { AppSidebar } from "@/components/app-sidebar";
import { NotificationBell } from "@/components/notification-bell";
import { UserMenu } from "@/components/user-menu";
import { LanguageToggle } from "@/components/language-toggle";
import { AssignmentPopup } from "@/components/assignment-popup";
import { ActivityTracker } from "@/components/activity-tracker";
import { getNewAssignments } from "@/lib/new-assignments";
import { whenLive } from "@/lib/accuracy/live-results";

async function learnerHasAccuracy(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string
): Promise<boolean> {
  try {
    const [steps, results] = await Promise.all([
      supabase.from("path_accuracy_steps").select("id").limit(1),
      whenLive((live) => {
        const q = supabase.from("accuracy_results").select("id").eq("user_id", userId).limit(1);
        return live ? q.is("deleted_at", null) : q;
      }),
    ]);
    return (steps.data?.length ?? 0) > 0 || (results.data?.length ?? 0) > 0;
  } catch {
    return false;
  }
}

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const t = await getTranslations("header");
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // Force a password change if an admin flagged this account for reset.
  if (user.user_metadata?.must_reset_password) {
    redirect("/reset-password?forced=1");
  }

  const { data: roles } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id);

  const isAdmin =
    roles?.some(
      (role) =>
        role.role === "super_admin" || role.role === "admin"
    ) ?? false;

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name")
    .eq("id", user.id)
    .single();

  // Accuracy links show for admins and for learners with an accuracy step in an assigned
  // path (RLS limits path_accuracy_steps to assigned paths) or an accuracy attempt.
  const showAccuracy = isAdmin || (await learnerHasAccuracy(supabase, user.id));

  // Courses / learning paths assigned since the learner last saw the pop-up.
  const newAssignments = await getNewAssignments(
    supabase,
    user,
    await getLocale()
  ).catch(() => []);

  return (
    <div className="app-bg flex min-h-screen flex-col lg:flex-row">
      <AssignmentPopup items={newAssignments} />
      <ActivityTracker />
      <AppSidebar isAdmin={isAdmin} showAccuracy={showAccuracy} />

      <main className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200/70 bg-white/80 px-4 backdrop-blur-md sm:px-8 lg:h-20">
          <div>
            <p className="text-xs text-slate-500 sm:text-sm">{t("welcomeBack")}</p>

            <h2 className="text-sm font-semibold text-slate-900 sm:text-base">
              {profile?.full_name || user.email}
            </h2>
          </div>

          <div className="flex items-center gap-3">
            <LanguageToggle tone="light" />
            <NotificationBell />

            <UserMenu
              fullName={profile?.full_name || ""}
              email={user.email || ""}
            />
          </div>
        </header>

        <div className="p-4 sm:p-6 lg:p-8">{children}</div>
      </main>
    </div>
  );
}