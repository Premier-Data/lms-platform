-- 007a: remove the OLD draft of the accuracy tables so the revised 007 can run.
-- Run in the LMS project veswdkvgcwtzjkcpjaft. Nothing here is applied automatically.
--
-- ORDER:
--   1. Run this file (007a_convert_old_accuracy_draft.sql).
--   2. Re-run 007_accuracy_path.sql.
--   3. Run 007_verify.sql.
--
-- Why: the old draft created accuracy_rounds with a path_id column,
-- path_accuracy_steps with kind/title/round/category/video columns, and
-- accuracy_step_masters. 007 uses "create table if not exists", so it would
-- skip those tables and leave the old shape in place.
--
-- Safety: the whole file is one transaction.
--   * If any old-draft table contains rows, it raises an exception naming the
--     table and drops nothing.
--   * If the old draft is not present (accuracy_step_masters is missing and
--     accuracy_rounds has no path_id column), it does nothing. Running it
--     after the revised 007 is therefore safe.
--   * It only touches the accuracy tables listed below. Policies and indexes
--     on those tables are removed with the tables. The old draft created no
--     functions or triggers.
--
-- Old-draft tables, dropped in dependency order:
--   accuracy_result_files, path_step_progress, accuracy_results,
--   accuracy_step_masters, path_accuracy_steps, accuracy_stat_categories,
--   accuracy_rounds
begin;
do $$
declare
  t text;
  n bigint;
  is_old_draft boolean;
begin
  is_old_draft :=
    to_regclass('public.accuracy_step_masters') is not null
    or exists (
      select 1 from information_schema.columns
      where table_schema = 'public'
        and table_name = 'accuracy_rounds'
        and column_name = 'path_id'
    )
    or exists (
      select 1 from information_schema.columns
      where table_schema = 'public'
        and table_name = 'path_accuracy_steps'
        and column_name = 'kind'
    );
  if not is_old_draft then
    raise notice '007a: old accuracy draft not found, nothing to do.';
    return;
  end if;
  -- 1. Row-count check on every old-draft table. No drop happens before this
  -- loop has finished.
  foreach t in array array[
    'accuracy_result_files',
    'path_step_progress',
    'accuracy_results',
    'accuracy_step_masters',
    'path_accuracy_steps',
    'accuracy_stat_categories',
    'accuracy_rounds'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('select count(*) from public.%I', t) into n;
      if n > 0 then
        raise exception
          '007a aborted, nothing dropped: table public.% has % row(s). Export or clear that data yourself, then run 007a again.',
          t, n;
      end if;
    end if;
  end loop;
  -- 2. All empty: drop in dependency order.
  drop table if exists public.accuracy_result_files;
  drop table if exists public.path_step_progress;
  drop table if exists public.accuracy_results;
  drop table if exists public.accuracy_step_masters;
  drop table if exists public.path_accuracy_steps;
  drop table if exists public.accuracy_stat_categories;
  drop table if exists public.accuracy_rounds;
end
$$;
commit;

