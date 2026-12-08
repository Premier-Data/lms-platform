-- Verification for 014 (Coder fixture ID on accuracy checks). Read-only. Run after 014.
-- 1. Column. Expected: 1 row (fixture_uid, integer).
select column_name, data_type from information_schema.columns
where table_schema = 'public' and table_name = 'accuracy_items' and column_name = 'fixture_uid';
-- 2. Check constraint. Expected: 1 row.
select conname from pg_constraint
where conrelid = 'public.accuracy_items'::regclass and contype = 'c'
  and conname = 'accuracy_items_fixture_uid_check';
-- 3. Checks with a fixture ID right now (informational).
select count(*) as checks_with_fixture from public.accuracy_items where fixture_uid is not null;
