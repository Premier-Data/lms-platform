"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Loader2,
  MoreHorizontal,
  Pencil,
  PlayCircle,
  Star,
  Target,
  Trash2,
  Video,
} from "lucide-react";
import { ITEM_STATUS_LABEL, itemStatus } from "@/lib/accuracy/items";

export type LibraryItem = {
  id: string;
  kind: "specific_stats" | "golden_accuracy" | "practice";
  title: string;
  sportName: string | null;
  roundName: string | null;
  categoryName: string | null;
  hasMaster: boolean;
  hasVideo: boolean;
  fixtureUid?: number | null;
  usedInPaths: number;
};

const KIND_STYLE = {
  specific_stats: { label: "Specific stats", icon: Target, cls: "bg-blue-100 text-blue-700" },
  golden_accuracy: { label: "Golden accuracy", icon: Star, cls: "bg-amber-100 text-amber-700" },
  practice: { label: "Practice game", icon: PlayCircle, cls: "bg-purple-100 text-purple-700" },
} as const;

export function AccuracyItemCard({ item }: { item: LibraryItem }) {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const style = KIND_STYLE[item.kind];
  const Icon = style.icon;
  const status = itemStatus(item.hasMaster);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    if (menuOpen) document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [menuOpen]);

  async function handleDelete() {
    setDeleting(true);
    setError("");
    const res = await fetch(`/api/admin/accuracy/items?id=${item.id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    setDeleting(false);
    if (!res.ok) {
      setError((data.error as string) ?? "Could not delete this item");
      return;
    }
    setConfirmDelete(false);
    router.refresh();
  }

  return (
    <div className="group relative rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:shadow-lg">
      <a href={`/admin/accuracy/${item.id}`} className="block">
        <div className="flex h-28 items-center justify-center overflow-hidden rounded-t-2xl bg-slate-100">
          <Icon size={36} className="text-slate-400" />
        </div>
        <div className="p-5 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${style.cls}`}>
              {style.label}
            </span>
            {item.sportName && (
              <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                {item.sportName}
              </span>
            )}
            {item.roundName && (
              <span className="inline-flex rounded-full bg-pd-red/10 px-2.5 py-1 text-xs font-medium text-pd-red">
                {item.roundName}
              </span>
            )}
            {item.categoryName && (
              <span className="inline-flex rounded-full bg-pd-red/10 px-2.5 py-1 text-xs font-medium text-pd-red">
                {item.categoryName}
              </span>
            )}
          </div>
          <h2 className="mt-3 font-semibold text-slate-900">{item.title}</h2>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium ${
                item.hasMaster ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"
              }`}
            >
              {item.hasMaster && <CheckCircle2 size={12} />}
              {ITEM_STATUS_LABEL[status]}
            </span>
            <span className="text-slate-500">
              {item.usedInPaths === 0
                ? "Not in a path"
                : `In ${item.usedInPaths} path${item.usedInPaths === 1 ? "" : "s"}`}
            </span>
            {item.fixtureUid && (
              <span className="rounded-full bg-slate-100 px-2.5 py-1 font-mono text-slate-600">Fixture {item.fixtureUid}</span>
            )}
            {item.hasVideo && (
              <span className="inline-flex items-center gap-1 text-slate-500">
                <Video size={12} /> Video
              </span>
            )}
          </div>
        </div>
      </a>
      <div ref={menuRef} className="absolute right-4 top-[116px] z-10">
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          className="rounded-lg bg-white/90 p-1.5 text-slate-500 shadow-sm transition hover:bg-white hover:text-slate-800"
          aria-label="Item actions"
        >
          <MoreHorizontal size={18} />
        </button>
        {menuOpen && (
          <div className="absolute right-0 mt-1 w-44 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
            <a
              href={`/admin/accuracy/${item.id}`}
              className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-700 transition hover:bg-slate-50"
            >
              <Pencil size={15} />
              Edit
            </a>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setError("");
                setConfirmDelete(true);
              }}
              className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-red-600 transition hover:bg-red-50"
            >
              <Trash2 size={15} />
              Delete
            </button>
          </div>
        )}
      </div>
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Delete item?</h2>
            <p className="mt-3 text-sm text-slate-500">
              This permanently deletes{" "}
              <span className="font-medium text-slate-700">{item.title}</span> and its master
              JSON. This cannot be undone.
            </p>
            {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
            <div className="mt-6 flex justify-end gap-3">
              <button
                onClick={() => setConfirmDelete(false)}
                className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                disabled={deleting}
                className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {deleting && <Loader2 size={16} className="animate-spin" />}
                <Trash2 size={16} />
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
