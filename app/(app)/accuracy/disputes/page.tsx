import { Suspense } from "react";
import { getViewer } from "@/lib/accuracy/auth";
import { PortProvider } from "@/lib/accuracy/port/context";
import { toPortViewer } from "@/lib/accuracy/port/viewer-props";
import DisputesClient from "@/components/accuracy-disputes/DisputesClient";

export const dynamic = "force-dynamic";

// /accuracy/disputes
// Disputes with a Daily tab and drill-down. Rows raised more than 14 Sydney days ago are archived
// and only a supervisor can show them. A learner sees disputes on their own attempts.
export default async function AccuracyDisputesPage() {
  const viewer = await getViewer();
  return (
    <PortProvider viewer={toPortViewer(viewer)}>
      <Suspense fallback={null}>
        <DisputesClient />
      </Suspense>
    </PortProvider>
  );
}