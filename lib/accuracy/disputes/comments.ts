// Pure helpers for dispute comments.
export const COMMENT_MAX_CHARS = 2000;
export const COMMENT_MAX_PER_DISPUTE = 500;

export type DisputeComment = {
  id: number;
  author_name: string;
  author_role: "learner" | "supervisor";
  body: string;
  created_at: string;
};

export function validateCommentBody(
  raw: unknown
): { ok: true; body: string } | { ok: false; error: "invalid_comment" } {
  if (typeof raw !== "string") return { ok: false, error: "invalid_comment" };
  const body = raw.trim();
  if (body.length < 1 || body.length > COMMENT_MAX_CHARS) return { ok: false, error: "invalid_comment" };
  return { ok: true, body };
}

/** The insert row. Author and role come from the viewer, never from the request body. */
export function buildCommentRow(
  disputeId: number,
  body: string,
  viewer: { userId: string; fullName: string; isAdmin: boolean }
) {
  return {
    dispute_id: disputeId,
    author_id: viewer.userId,
    author_name: viewer.fullName,
    author_role: viewer.isAdmin ? ("supervisor" as const) : ("learner" as const),
    body,
  };
}

export type CommentRow = {
  id: number;
  author_name: string | null;
  author_role: string | null;
  body: string;
  created_at: string;
};

export function toCommentDto(row: CommentRow): DisputeComment {
  return {
    id: row.id,
    author_name: row.author_name ?? "",
    author_role: row.author_role === "supervisor" ? "supervisor" : "learner",
    body: row.body,
    created_at: row.created_at,
  };
}
