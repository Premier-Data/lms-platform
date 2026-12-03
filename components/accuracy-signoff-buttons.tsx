"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Sign off or clear one learner's step. Admin only: the route checks the role.
export function AccuracySignoffButtons({
  stepId,
  userId,
  signedOff,
}: {
  stepId: string;
  userId: string;
  signedOff: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(action: "signoff" | "clear") {
    setBusy(true);
    setError("");
    const res = await fetch("/api/admin/accuracy/signoff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ step_id: stepId, user_id: userId, action }),
    });
    setBusy(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Failed");
      return;
    }
    router.refresh();
  }

  return (
    <span className="inline-flex items-center gap-2">
      {signedOff ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => send("clear")}
          className="rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
        >
          Clear sign-off
        </button>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => send("signoff")}
          className="rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
        >
          Sign off
        </button>
      )}
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  );
}
