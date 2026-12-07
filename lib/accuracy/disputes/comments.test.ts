import { describe, expect, it } from "vitest";
import { buildCommentRow, toCommentDto, validateCommentBody } from "./comments";

describe("validateCommentBody", () => {
  it("rejects empty, whitespace only, non-string and too long", () => {
    for (const v of ["", "   \n", 5, null, undefined, "x".repeat(2001)]) {
      expect(validateCommentBody(v)).toEqual({ ok: false, error: "invalid_comment" });
    }
  });
  it("accepts 1 and 2000 characters and trims", () => {
    expect(validateCommentBody("a")).toEqual({ ok: true, body: "a" });
    expect(validateCommentBody("x".repeat(2000)).ok).toBe(true);
    expect(validateCommentBody("  hi  ")).toEqual({ ok: true, body: "hi" });
  });
});

describe("buildCommentRow", () => {
  it("takes author and role from the viewer", () => {
    expect(buildCommentRow(5, "hello", { userId: "u1", fullName: "Ann", isAdmin: false })).toEqual({
      dispute_id: 5,
      author_id: "u1",
      author_name: "Ann",
      author_role: "learner",
      body: "hello",
    });
    expect(buildCommentRow(5, "hello", { userId: "u2", fullName: "Boss", isAdmin: true }).author_role).toBe("supervisor");
  });
});

describe("toCommentDto", () => {
  it("never leaks the author id and defaults the role to learner", () => {
    const dto = toCommentDto({ id: 1, author_name: null, author_role: null, body: "b", created_at: "t" });
    expect(dto).toEqual({ id: 1, author_name: "", author_role: "learner", body: "b", created_at: "t" });
  });
});