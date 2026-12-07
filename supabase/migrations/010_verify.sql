-- Verification for 010 (accuracy_results comparison columns). Read-only. Run after 010.
-- 1. RLS and policies. Expected: rls_enabled = true, one SELECT policy.
select c.relname as table_name,
       c.relrowsecurity as rls_enabled,
       coalesce(string_agg(p.polname, ', ' order by p.polname), '(no policies)') as policies
from pg_class c
join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
left join pg_policy p on p.polrelid = c.oid
where c.relname = 'accuracy_results'
group by c.relname, c.relrowsecurity;
-- 2. Columns and index. Expected: 4 columns, 1 unique index.
select column_name
from information_schema.columns
where table_schema = 'public' and table_name = 'accuracy_results'
  and column_name in ('check_no', 'master_version_id', 'graded_with_version', 'regraded_at')
order by column_name;
select indexname from pg_indexes
where schemaname = 'public' and tablename = 'accuracy_results'
  and indexname = 'accuracy_results_check_no_key';
-- 3. Problems. Every row should show problems = 0.
select 'results without a check number' as check_name, count(*) as problems
from public.accuracy_results where check_no is null
union all
select 'duplicate check numbers', count(*) from (
  select check_no from public.accuracy_results group by check_no having count(*) > 1
) d
union all
select 'results whose version id points nowhere', count(*)
from public.accuracy_results r
where r.master_version_id is not null
  and not exists (select 1 from public.accuracy_master_versions v where v.id = r.master_version_id);
-- 4. Legacy attempts (graded before 009, regrade once). Informational.
select count(*) as legacy_results_without_master_version
from public.accuracy_results where master_version_id is null;
