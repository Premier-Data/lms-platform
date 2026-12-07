import { describe, expect, it } from "vitest";
import {
  canComment,
  canDelete,
  canEditMaster,
  canRaise,
  canResolve,
  canRestore,
  canSeeArchived,
  type Actor,
} from "./permissions";

const anonymous: Actor = { userId: null, isAdmin: false };
const learner: Actor = { userId: "l1", isAdmin: false };
const admin: Actor = { userId: "a1", isAdmin: true };
const superAdmin: Actor = { userId: "s1", isAdmin: true };

describe("dispute permissions matrix", () => {
  it("raise: the owner may flag any row", () => {
    for (const status of ["exact", "wrong_stat", "wrong_player", "wrong_team", "missed", "extra"] as const) {
      expect(canRaise(learner, { isOwner: true }, status)).toBe(true);
    }
  });
  it("raise: a learner who is not the owner may flag nothing", () => {
    for (const status of ["wrong_stat", "missed", "extra"] as const) {
      expect(canRaise(learner, { isOwner: false }, status)).toBe(false);
    }
  });
  it("raise: an admin who is not the owner may flag only missed and extra rows", () => {
    for (const a of [admin, superAdmin]) {
      expect(canRaise(a, { isOwner: false }, "missed")).toBe(true);
      expect(canRaise(a, { isOwner: false }, "extra")).toBe(true);
      expect(canRaise(a, { isOwner: false }, "wrong_stat")).toBe(false);
      expect(canRaise(a, { isOwner: false }, "exact")).toBe(false);
    }
  });
  it("raise: an admin who owns the attempt may flag any row", () => {
    expect(canRaise(admin, { isOwner: true }, "wrong_stat")).toBe(true);
  });
  it("raise: anonymous may not", () => {
    expect(canRaise(anonymous, { isOwner: true }, "missed")).toBe(false);
  });
  it("resolve, delete, restore, edit master and see archived are admin only", () => {
    for (const fn of [canResolve, canDelete, canRestore, canEditMaster, canSeeArchived]) {
      expect(fn(admin)).toBe(true);
      expect(fn(superAdmin)).toBe(true);
      expect(fn(learner)).toBe(false);
      expect(fn(anonymous)).toBe(false);
    }
  });
  it("comment: raiser, owner and admin, not a learner outside the dispute, not anonymous", () => {
    expect(canComment(learner, { isOwner: true })).toBe(true);
    expect(canComment(learner, { isOwner: false, isRaiser: true })).toBe(true);
    expect(canComment(learner, { isOwner: false })).toBe(false);
    expect(canComment(admin, { isOwner: false })).toBe(true);
    expect(canComment(superAdmin, { isOwner: false })).toBe(true);
    expect(canComment(anonymous, { isOwner: true })).toBe(false);
  });
});
