-- Verification for 013 (history soft delete). Read-only. Run after 013.
-- 1. Columns. Expected: 3 rows (deleted_at, deleted_by, category).
select column_name, data_type from information_schema.columns
where table_schema = 'public' and table_name = 'accuracy_results'
  and column_name in ('deleted_at', 'deleted_by', 'category')
order by column_name;
-- 2. Category check constraint. Expected: 1 row.
select conname from pg_constraint
where conrelid = 'public.accuracy_results'::regclass and contype = 'c'
  and conname = 'accuracy_results_category_check';
-- 3. Deleted checks right now (informational).
select count(*) as deleted_checks from public.accuracy_results where deleted_at is not null;
