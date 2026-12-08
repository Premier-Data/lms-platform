// A deleted check (accuracy_results.deleted_at set, migration 013) no longer counts toward a
// learner's progress. Every read that decides progress or pass state goes through whenLive, so
// the rule lives in one place. Before migration 013 the column does not exist: the query is
// then run again without the filter, which is the behaviour from before deleting existed.
type QueryError = { code?: string; message?: string } | null;

/** True when Supabase says accuracy_results.deleted_at does not exist (migration 013 not run). */
export function missingDeletedColumn(error: QueryError | undefined): boolean {
  return !!error && (error.code === "42703" || /deleted_at/.test(error.message ?? ""));
}

/**
 * Runs `build(true)`, a query that only returns live (not deleted) results. If the column is
 * missing, runs `build(false)`, the same query without the filter.
 */
export async function whenLive<T extends { error: QueryError }>(
  build: (live: boolean) => PromiseLike<T>
): Promise<T> {
  const first = await build(true);
  if (!missingDeletedColumn(first.error)) return first;
  return build(false);
}
