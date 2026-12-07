// Maps a failed comment request to an accuracyDisputes message key.
export type CommentErrorKey =
  | "commentForbidden"
  | "commentClosed"
  | "commentSendFailed"
  | "commentLoadFailed";

export function commentErrorKey(e: unknown, phase: "load" | "send"): CommentErrorKey {
  const status = typeof e === "object" && e !== null ? (e as { status?: unknown }).status : undefined;
  if (status === 403) return "commentForbidden";
  if (status === 409) return "commentClosed";
  return phase === "load" ? "commentLoadFailed" : "commentSendFailed";
}
