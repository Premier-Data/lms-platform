"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileJson, Loader2, Upload } from "lucide-react";
import { ITEM_STATUS_LABEL, itemStatus } from "@/lib/accuracy/items";

export function AccuracyMasterUpload({
  itemId,
  fileName,
  uploadedAt,
}: {
  itemId: string;
  fileName: string | null;
  uploadedAt: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [statCount, setStatCount] = useState<number | null>(null);
  const status = itemStatus(fileName !== null);

  async function upload(file: File) {
    setBusy(true);
    setError("");
    const fd = new FormData();
    fd.append("item_id", itemId);
    fd.append("file", file);
    const res = await fetch("/api/admin/accuracy/items", { method: "POST", body: fd });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError((data.error as string) ?? "Upload failed");
      return;
    }
    setStatCount(Array.isArray(data.stats) ? (data.stats as string[]).length : null);
    router.refresh();
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6">
      <h2 className="text-lg font-semibold text-slate-900">Master JSON</h2>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <FileJson size={22} className="text-slate-400" />
          <div>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
                fileName ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"
              }`}
            >
              {fileName && <CheckCircle2 size={12} />}
              {ITEM_STATUS_LABEL[status]}
            </span>
            {fileName && (
              <p className="mt-1 text-sm text-slate-600">
                {fileName}
                {uploadedAt && (
                  <span className="text-slate-400">
                    {" "}
                    uploaded {new Date(uploadedAt).toLocaleDateString("en-AU")}
                  </span>
                )}
              </p>
            )}
            {statCount !== null && (
              <p className="mt-1 text-xs text-slate-500">{statCount} stat types found in the file.</p>
            )}
          </div>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50">
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
          {fileName ? "Replace master" : "Upload master"}
          <input
            type="file"
            accept=".json,application/json"
            className="hidden"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {fileName && (
        <p className="mt-3 text-xs text-slate-500">
          Replacing the master affects future grading only. Past results are kept as recorded.
        </p>
      )}
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
    </div>
  );
}
