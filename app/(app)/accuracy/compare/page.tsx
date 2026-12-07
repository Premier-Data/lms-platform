import { Suspense } from "react";
import { getViewer } from "@/lib/accuracy/auth";
import { PortProvider } from "@/lib/accuracy/port/context";
import { toPortViewer } from "@/lib/accuracy/port/viewer-props";
import CompareClient from "@/components/accuracy-compare/CompareClient";

export const dynamic = "force-dynamic";

// /accuracy/compare?check=<number>
// The comparison of one attempt. A learner sees their own attempts read-only and can raise
// disputes on rows. A supervisor can also edit the master and resolve disputes.
export default async function AccuracyComparePage() {
  const viewer = await getViewer();
  return (
    <PortProvider viewer={toPortViewer(viewer)}>
      <Suspense fallback={null}>
        <CompareClient />
      </Suspense>
    </PortProvider>
  );
}