-- Accuracy checks: Coder fixture ID (run in the LMS project veswdkvgcwtzjkcpjaft).
-- Nothing here is applied automatically. Run after 013 (history soft delete). Safe to re-run.
-- Then run 014_verify.sql.
--
--   accuracy_items.fixture_uid   the Premier Data Coder fixture ID (the API "uid", the FIXTURE
--                                column in the Coder Games list, for example 35371). The master is
--                                fetched by this ID and the check shows it next to its number.
--
-- Several checks may point at one fixture, so there is no unique index. Nothing is dropped and
-- existing rows keep NULL. Until this is run the app still works: the ID is then read back from
-- the master file name (coder-api:<uid>:<sessionId>).
begin;
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'accuracy_results' and column_name = 'deleted_at'
  ) then
    raise exception '014 aborted: run 013 first';
  end if;
end $$;
alter table public.accuracy_items add column if not exists fixture_uid integer;
alter table public.accuracy_items drop constraint if exists accuracy_items_fixture_uid_check;
alter table public.accuracy_items add constraint accuracy_items_fixture_uid_check
  check (fixture_uid is null or fixture_uid > 0);
commit;
