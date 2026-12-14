// Events that are ignored everywhere (Coder fetch and master merge) until told otherwise.
// Own Goal and Drop Ball carry no graded stat. Ids and codes are compared without case, spaces, "-" and "_",
// so "own-goal", "OwnGoal" and "Own Goal" are the same event, as are "restart", "DropBall" and "drop-ball".
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const IGNORED_KEYS: ReadonlySet<string> = new Set(["owngoal", "dropball", "restart"]);
export const isIgnoredEventCode = (code: string | null | undefined): boolean => IGNORED_KEYS.has(squash(code ?? ""));
