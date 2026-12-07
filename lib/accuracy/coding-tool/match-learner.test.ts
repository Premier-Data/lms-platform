import { describe, expect, it } from "vitest";
import { resolveLearnerForSession, type CodingLearner } from "./match-learner";

const L = (id: string, name: string, codingUserId: string | null = null): CodingLearner => ({
  id,
  name,
  email: `${id}@x.com`,
  codingUserId,
});

describe("resolveLearnerForSession", () => {
  it("matches by stored coding user id", () => {
    const r = resolveLearnerForSession({ userId: "u1", userName: "Someone Else" }, [L("a", "Jan Pabalate", "u1"), L("b", "B")]);
    expect(r).toEqual({ kind: "id", learnerId: "a" });
  });
  it("an id match beats a name match", () => {
    const r = resolveLearnerForSession({ userId: "u1", userName: "Jan Pabalate" }, [L("a", "Other", "u1"), L("b", "Jan Pabalate")]);
    expect(r).toEqual({ kind: "id", learnerId: "a" });
  });
  it("two learners with one coding id are ambiguous", () => {
    const r = resolveLearnerForSession({ userId: "u1", userName: null }, [L("a", "A", "u1"), L("b", "B", "u1")]);
    expect(r).toEqual({ kind: "ambiguous", candidateIds: ["a", "b"] });
  });
  it("matches by normalised name when no id matches", () => {
    const r = resolveLearnerForSession({ userId: "zz", userName: "jan  PABALATE" }, [L("a", "Jan Pabalate"), L("b", "Other")]);
    expect(r).toEqual({ kind: "name", learnerId: "a" });
  });
  it("ignores accents when matching names", () => {
    const r = resolveLearnerForSession({ userId: "zz", userName: "Nguyen Van An" }, [L("a", "Nguyễn Văn An")]);
    expect(r).toEqual({ kind: "name", learnerId: "a" });
  });
  it("name match skips learners that already have a different stored id", () => {
    const r = resolveLearnerForSession({ userId: "zz", userName: "Jan Pabalate" }, [L("a", "Jan Pabalate", "other")]);
    expect(r).toEqual({ kind: "none", candidateIds: [] });
  });
  it("two name matches are ambiguous", () => {
    const r = resolveLearnerForSession({ userId: "zz", userName: "Jan Pabalate" }, [L("a", "Jan Pabalate"), L("b", "jan pabalate")]);
    expect(r).toEqual({ kind: "ambiguous", candidateIds: ["a", "b"] });
  });
  it("no name and no id gives none", () => {
    expect(resolveLearnerForSession({ userId: "zz", userName: null }, [L("a", "A")])).toEqual({ kind: "none", candidateIds: [] });
    expect(resolveLearnerForSession({ userId: "zz", userName: "  " }, [L("a", "A")])).toEqual({ kind: "none", candidateIds: [] });
  });
});
