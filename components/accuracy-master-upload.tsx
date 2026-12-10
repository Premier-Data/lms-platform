"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CheckCircle2, CloudDownload, FileJson, Loader2, Upload } from "lucide-react";
import { ITEM_STATUS_LABEL, itemStatus } from "@/lib/accuracy/items";
import { fixtureUidFromFileName } from "@/lib/accuracy/coder-api/file-name";
import { AccuracyMasterMerge } from "@/components/accuracy-master-merge";

export function AccuracyMasterUpload({
  itemId,
  fileName,
  uploadedAt,
  matchSlug,
  fixtureUid,
}: {
  itemId: string;
  fileName: string | null;
  uploadedAt: string | null;
  matchSlug?: string | null;
  fixtureUid?: number | null;
}) {
  const router = useRouter();
  const t = useTranslations("accuracyBuilder");
  const [sessionId, setSessionId] = useState("");
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState("");
  const [fetchNote, setFetchNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [statCount, setStatCount] = useState<number | null>(null);
  const status = itemStatus(fileName !== null);
  const masterFixture = fixtureUidFromFileName(fileName);
  const fixtureMismatch = !!fixtureUid && masterFixture !== null && masterFixture !== fixtureUid;
  // "Master from SportsCode XML (per-stat windows)": off grades start = end, on grades start..start+window per stat.
  const [xmlWindow, setXmlWindow] = useState(false);
  const [windowBusy, setWindowBusy] = useState(false);
  const [windowNote, setWindowNote] = useState("");

  useEffect(() => {
    if (!fileName) return;
    let live = true;
    fetch(`/api/admin/accuracy/masters/xml-window?item_id=${itemId}`)
      .then((r) => r.json())
      .then((d) => {
        if (live && typeof d.xmlWindow === "boolean") setXmlWindow(d.xmlWindow);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [itemId, fileName, uploadedAt]);

  async function toggleWindow(enabled: boolean) {
    setWindowBusy(true);
    setError("");
    setWindowNote("");
    const res = await fetch("/api/admin/accuracy/masters/xml-window", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ item_id: itemId, enabled }),
    });
    const data = await res.json().catch(() => ({}));
    setWindowBusy(false);
    if (!res.ok) {
      setError((data.error as string) ?? "Could not change the setting");
      return;
    }
    setXmlWindow(enabled);
    setWindowNote(data.changed ? "Saved as a new master version. Regrade stored results to apply it to them." : "");
    router.refresh();
  }

  async function upload(file: File) {
    setBusy(true);
    setError("");
    const fd = new FormData();
    fd.append("item_id", itemId);
    fd.append("file", file);
    fd.append("xml_window", xmlWindow ? "true" : "false");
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
    const send = (confirmReplace: boolean) =>
      fetch("/api/admin/accuracy/masters/fetch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item_id: itemId,
          session_id: sessionId.trim() || undefined,
          confirm_replace: confirmReplace || undefined,
        }),
      });
    let res = await send(false);
    let data = await res.json().catch(() => ({}));
    // An existing master is replaced only after the admin confirms.
    if (res.status === 409 && data.will_replace) {
      if (!window.confirm(t("muReplaceConfirm", { file: String(data.current_file ?? "") }))) {
        setFetching(false);
        return;
      }
      res = await send(true);
      data = await res.json().catch(() => ({}));
    }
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
      <label className="mt-3 flex items-start gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={xmlWindow}
          disabled={windowBusy || busy}
          onChange={(e) => (fileName ? void toggleWindow(e.target.checked) : setXmlWindow(e.target.checked))}
        />
        <span>
          Master from SportsCode XML (per-stat windows)
          <span className="block text-xs text-slate-500">
            Leave off unless this JSON was converted from SportsCode XML. On grades each event from its start to start + 10s, as the dashboard does for XML masters.
          </span>
        </span>
      </label>
      {windowNote && <p className="mt-1 text-xs text-green-700">{windowNote}</p>}
      {fixtureMismatch && (
        <p role="alert" className="mt-3 text-sm text-amber-700">
          {t("mmFixtureMismatch", { master: masterFixture ?? 0, item: fixtureUid ?? 0 })}
        </p>
      )}
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      {fileName && <AccuracyMasterMerge itemId={itemId} />}
      <div className="mt-5 border-t border-slate-100 pt-4">
        <h3 className="text-sm font-semibold text-slate-900">{t("muFetchTitle")}</h3>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <div className="text-sm text-slate-700">
            {t("muFixtureId")}
            <p className="mt-1 w-44 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-700">
              {fixtureUid ?? "-"}
            </p>
          </div>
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
            disabled={fetching || (!fixtureUid && !matchSlug)}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            {fetching ? <Loader2 size={16} className="animate-spin" /> : <CloudDownload size={16} />}
            {t("muFetch")}
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-500">{t("muFetchHint")}</p>
        {!fixtureUid && <p className="mt-1 text-xs text-amber-700">{t("muNoFixture")}</p>}
        {fetchNote && <p className="mt-2 text-sm text-green-700">{fetchNote}</p>}
        {fetchError && <p className="mt-2 whitespace-pre-wrap text-sm text-red-600">{fetchError}</p>}
      </div>
    </div>
  );
}
