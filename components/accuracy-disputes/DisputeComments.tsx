"use client";

// Comment thread of one dispute. LMS-written, not ported. Talks to the server only through the
// shim functions (no direct fetch, no admin client). A comment never changes the dispute status.
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { MessageSquare, Send } from "lucide-react";
import {
  addDisputeComment,
  getDisputeComments,
  type DisputeComment,
} from "@/lib/accuracy/port/api/disputes";
import { COMMENT_MAX_CHARS } from "@/lib/accuracy/disputes/comments";
import { commentErrorKey } from "@/lib/accuracy/disputes/comment-errors";

export default function DisputeComments({
  disputeId,
  compact = false,
  collapsed = false,
}: {
  disputeId: number;
  compact?: boolean;
  collapsed?: boolean;
}) {
  const t = useTranslations("accuracyDisputes");
  const [open, setOpen] = useState(!collapsed);
  const [comments, setComments] = useState<DisputeComment[] | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Loads on mount, or on first expand when collapsed. State is only set in the callbacks.
  const loadFailedMessage = t("commentLoadFailed");
  const forbiddenMessage = t("commentForbidden");
  const closedMessage = t("commentClosed");
  const loading = open && comments === null && error === null;
  useEffect(() => {
    if (!open) return;
    let live = true;
    getDisputeComments(disputeId)
      .then((list) => live && setComments(list))
      .catch((e) => {
        if (!live) return;
        const key = commentErrorKey(e, "load");
        setError(key === "commentForbidden" ? forbiddenMessage : key === "commentClosed" ? closedMessage : loadFailedMessage);
      });
    return () => {
      live = false;
    };
  }, [open, disputeId, loadFailedMessage, forbiddenMessage, closedMessage]);

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      const created = await addDisputeComment(disputeId, body);
      setComments((cur) => [...(cur ?? []), created]);
      setText("");
    } catch (e) {
      // Keep the typed text so nothing is lost.
      setError(t(commentErrorKey(e, "send")));
    } finally {
      setSending(false);
    }
  }

  if (collapsed && !open) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
      >
        <MessageSquare size={12} /> {t("commentsToggle")}
      </button>
    );
  }

  return (
    <div
      className={`${compact ? "mb-2" : "mb-3"} rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="mb-1 flex items-center gap-1 font-semibold text-slate-600">
        <MessageSquare size={12} /> {t("comments")}
      </div>
      {loading && <p className="text-slate-500">{t("commentsLoading")}</p>}
      {!loading && comments !== null && comments.length === 0 && (
        <p className="text-slate-500">{t("commentsEmpty")}</p>
      )}
      {comments !== null && comments.length > 0 && (
        <ul className="mb-2 max-h-48 space-y-1.5 overflow-y-auto">
          {comments.map((c) => (
            <li key={c.id} className="rounded-md bg-white p-1.5 shadow-sm">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                <span className="font-semibold text-slate-700">{c.author_name}</span>
                <span
                  className={`rounded px-1 py-px font-semibold ${
                    c.author_role === "supervisor" ? "bg-indigo-100 text-indigo-700" : "bg-emerald-100 text-emerald-700"
                  }`}
                >
                  {c.author_role === "supervisor" ? t("roleSupervisor") : t("roleLearner")}
                </span>
                <span>{new Date(c.created_at).toLocaleString()}</span>
              </div>
              <p className="mt-0.5 whitespace-pre-wrap break-words text-slate-800">{c.body}</p>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-1.5">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, COMMENT_MAX_CHARS))}
          rows={compact ? 1 : 2}
          placeholder={t("commentPlaceholder")}
          aria-label={t("commentPlaceholder")}
          className="w-full resize-y rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 outline-none focus:border-slate-500"
        />
        <button
          type="button"
          onClick={send}
          disabled={sending || text.trim() === ""}
          className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
        >
          <Send size={12} /> {t("commentSend")}
        </button>
      </div>
      <div className="mt-0.5 text-right text-[10px] text-slate-400">
        {t("commentCounter", { count: text.length, max: COMMENT_MAX_CHARS })}
      </div>
      {error && (
        <p role="alert" className="mt-1 text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
