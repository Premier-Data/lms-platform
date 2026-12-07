// Who may do what with disputes and master edits. Pure. The routes enforce these rules and
// the matrix is tested in permissions.test.ts.
import type { MatchStatus } from "../compare/xml-compare";
import { canFlagRowPure } from "../port/dispute-permissions";

export type Actor = {
  /** null for an anonymous request. */
  userId: string | null;
  isAdmin: boolean;
};

export type DisputeContext = {
  /** The viewer owns the attempt (is the learner it was graded for). */
  isOwner: boolean;
  /** The viewer raised the dispute. */
  isRaiser?: boolean;
};

export const signedIn = (a: Actor) => a.userId != null;

/** Raise or re-flag a row. The owner may flag any row, an admin who is not the owner only missed and extra rows. */
export function canRaise(a: Actor, ctx: DisputeContext, rowStatus: MatchStatus): boolean {
  if (!signedIn(a)) return false;
  if (!ctx.isOwner && !a.isAdmin) return false;
  return canFlagRowPure(rowStatus, { isAllocated: ctx.isOwner, isLoggedIn: true, hasCheck: true });
}

export const canResolve = (a: Actor) => signedIn(a) && a.isAdmin;
export const canDelete = canResolve;
export const canRestore = canResolve;
export const canEditMaster = canResolve;
export const canSeeArchived = canResolve;

/** Read or write comments: the raiser, the owner of the attempt, or an admin. */
export function canComment(a: Actor, ctx: DisputeContext): boolean {
  return signedIn(a) && (a.isAdmin || ctx.isOwner || ctx.isRaiser === true);
}
