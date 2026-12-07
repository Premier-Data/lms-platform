// Matching a coding-tool session to an LMS learner. Never guesses.
import { normalizeForMatch } from "../grade-all";

export type CodingLearner = { id: string; name: string; email: string; codingUserId: string | null };

export type LearnerMatch =
  | { kind: "id"; learnerId: string }
  | { kind: "name"; learnerId: string }
  | { kind: "none" | "ambiguous"; candidateIds: string[] };

export function resolveLearnerForSession(
  session: { userId: string; userName: string | null },
  learners: CodingLearner[]
): LearnerMatch {
  const byId = learners.filter((l) => l.codingUserId !== null && l.codingUserId === session.userId);
  if (byId.length === 1) return { kind: "id", learnerId: byId[0].id };
  if (byId.length > 1) return { kind: "ambiguous", candidateIds: byId.map((l) => l.id) };

  const want = normalizeForMatch(session.userName ?? "");
  if (!want) return { kind: "none", candidateIds: [] };
  const byName = learners.filter((l) => !l.codingUserId && normalizeForMatch(l.name) === want);
  if (byName.length === 1) return { kind: "name", learnerId: byName[0].id };
  if (byName.length > 1) return { kind: "ambiguous", candidateIds: byName.map((l) => l.id) };
  return { kind: "none", candidateIds: [] };
}
