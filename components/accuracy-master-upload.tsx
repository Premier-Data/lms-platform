"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CheckCircle2, CloudDownload, FileJson, Loader2, Upload } from "lucide-react";
import { ITEM_STATUS_LABEL, itemStatus } from "@/lib/accuracy/items";

export function AccuracyMasterUpload({
  itemId,
  fileName,
  uploadedAt,
  matchSlug,
}: {
  itemId: string;
  fileName: string | null;
  uploadedAt: string | null;
  matchSlug?: string | null;
}) {
  const router = useRouter();
  const t = useTranslations("accuracyBuilder");
  const [slug, setSlug] = useState(matchSlug ?? "");
  const [sessionId, setSessionId] = useState("");
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState("");
  const [fetchNote, setFetchNote] = useState("");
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

  async function fetchMaster() {
    setFetching(true);
    setFetchError("");
    setFetchNote("");
    const res = await fetch("/api/admin/accuracy/masters/fetch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        item_id: itemId,
        match_slug: slug.trim() || undefined,
        session_id: sessionId.trim() || undefined,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setFetching(false);
    if (!res.ok) {
      // Shown verbatim: it names every stat combination the converter does not know.
      setFetchError((data.error as string) ?? t("muFetchFailed"));
      return;
    }
    const count = Array.isArray(data.stats) ? (data.stats as string[]).length : 0;
    setFetchNote(t("muFetched", { file: String(data.file_name ?? ""), count }));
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
      <div className="mt-5 border-t border-slate-100 pt-4">
        <h3 className="text-sm font-semibold text-slate-900">{t("muFetchTitle")}</h3>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <label className="text-sm text-slate-700">
            {t("muMatchSlug")}
            <input
              className="mt-1 block w-44 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-pd-red focus:outline-none"
              value={slug}
              placeholder="pd-815-32797"
              onChange={(e) => setSlug(e.target.value)}
            />
          </label>
          <label className="text-sm text-slate-700">
            {t("muSessionId")}
            <input
              className="mt-1 block w-80 max-w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-pd-red focus:outline-none"
              value={sessionId}
              onChange={(e) => setSessionId(e.target.value)}
            />
          </label>
          <button
            type="button"
            onClick={fetchMaster}
            disabled={fetching || !slug.trim()}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            {fetching ? <Loader2 size={16} className="animate-spin" /> : <CloudDownload size={16} />}
            {t("muFetch")}
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-500">{t("muFetchHint")}</p>
        {fetchNote && <p className="mt-2 text-sm text-green-700">{fetchNote}</p>}
        {fetchError && <p className="mt-2 whitespace-pre-wrap text-sm text-red-600">{fetchError}</p>}
      </div>
    </div>
  );
}
