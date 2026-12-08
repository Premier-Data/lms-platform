// Masters fetched from the Coder API are stored with file_name "coder-api:<fixtureUid>:<sessionId>".
// This is a record of what was fetched, and the fallback fixture link until migration 014 is run.
const FILE_RE = /^coder-api:(\d{1,10}):([^\s:]+)$/;

export const coderMasterFileName = (fixtureUid: number, sessionId: string) => `coder-api:${fixtureUid}:${sessionId}`;

export function fixtureUidFromFileName(fileName: string | null | undefined): number | null {
  const m = fileName ? FILE_RE.exec(fileName) : null;
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** match_slug of the old coding tool for a Coder fixture: pd-<competitionId>-<uid>. */
export const matchSlugFor = (competitionId: number, fixtureUid: number) => `pd-${competitionId}-${fixtureUid}`;
