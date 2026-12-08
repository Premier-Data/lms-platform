import { getViewer } from "@/lib/accuracy/auth";
import { PortProvider } from "@/lib/accuracy/port/context";
import { toPortViewer } from "@/lib/accuracy/port/viewer-props";
import HistoryClient from "@/components/accuracy-history/HistoryClient";

export const dynamic = "force-dynamic";

// /accuracy/history
// Saved accuracy checks laid out like the reporting dashboard (check #, soft delete, deleted view).
// Learners see their own checks and cannot delete; admins also get the analyst and location tabs.
export default async function AccuracyHistoryPage() {
  const viewer = await getViewer();
  return (
    <PortProvider viewer={toPortViewer(viewer)}>
      <HistoryClient isAdmin={viewer?.isAdmin ?? false} />
    </PortProvider>
  );
}