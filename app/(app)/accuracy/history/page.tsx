import { getViewer } from "@/lib/accuracy/auth";
import { PortProvider } from "@/lib/accuracy/port/context";
import { toPortViewer } from "@/lib/accuracy/port/viewer-props";
import HistoryClient from "@/components/accuracy-history/HistoryClient";

export const dynamic = "force-dynamic";

// /accuracy/history
// Every attempt, per learner and per check, with a trend chart. Learners see their own.
export default async function AccuracyHistoryPage() {
  const viewer = await getViewer();
  return (
    <PortProvider viewer={toPortViewer(viewer)}>
      <HistoryClient isAdmin={viewer?.isAdmin ?? false} />
    </PortProvider>
  );
}