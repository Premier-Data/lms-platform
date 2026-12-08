-- Accuracy history soft delete and category (run in the LMS project veswdkvgcwtzjkcpjaft).
-- Nothing here is applied automatically. Run after 010 (check_no). Safe to re-run.
-- Then run 013_verify.sql.
--
--   accuracy_results.deleted_at   set when an admin deletes a check from the history page.
--   accuracy_results.deleted_by   display name of the admin who deleted it.
--   accuracy_results.category     optional per-check category override
--                                 (full_game, specific_stats, golden_accuracy). NULL means
--                                 the category is taken from the check item.
--
-- A deleted check is hidden from the history list and no longer counts toward learning path
-- progress or pass state (the app ignores rows with deleted_at set; completion is computed on
-- read, nothing is stored). Its files, disputes and master versions are not changed and nothing
-- is dropped. Restore clears both deleted columns and the check counts again.
--
-- RLS: unchanged. The select policy from 007 still applies; all writes use the service role.
begin;
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'accuracy_results' and column_name = 'check_no'
  ) then
    raise exception '013 aborted: run 010 first';
  end if;
end $$;
alter table public.accuracy_results add column if not exists deleted_at timestamptz;
alter table public.accuracy_results add column if not exists deleted_by text;
alter table public.accuracy_results add column if not exists category text;
alter table public.accuracy_results drop constraint if exists accuracy_results_category_check;
alter table public.accuracy_results add constraint accuracy_results_category_check
  check (category is null or category in ('full_game', 'specific_stats', 'golden_accuracy'));
create index if not exists accuracy_results_deleted_idx
  on public.accuracy_results (deleted_at) where deleted_at is not null;
commit;
