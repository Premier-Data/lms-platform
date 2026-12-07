-- Verification for 011 (disputes). Read-only. Run after 011.
-- 1. RLS and policies. Expected: both tables rls_enabled = true, one SELECT policy each.
select c.relname as table_name,
       c.relrowsecurity as rls_enabled,
       coalesce(string_agg(p.polname || ' (' ||
         case p.polcmd when 'r' then 'SELECT' when 'a' then 'INSERT'
           when 'w' then 'UPDATE' when 'd' then 'DELETE' else 'ALL' end || ')',
         ', ' order by p.polname), '(no policies)') as policies
from pg_class c
join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
left join pg_policy p on p.polrelid = c.oid
where c.relname in ('accuracy_disputes', 'accuracy_dispute_comments')
group by c.relname, c.relrowsecurity
order by c.relname;
-- 2. Unique partial index. Expected: 1 row.
select indexname, indexdef from pg_indexes
where schemaname = 'public' and tablename = 'accuracy_disputes'
  and indexname = 'accuracy_disputes_row_key';
-- 3. Check constraints. Expected: side, category, status on disputes, body length on comments.
select conrelid::regclass as on_table, conname, pg_get_constraintdef(oid) as definition
from pg_constraint
where contype = 'c'
  and conrelid in ('public.accuracy_disputes'::regclass, 'public.accuracy_dispute_comments'::regclass)
order by 1, 2;
-- 4. Problems. Every row should show problems = 0.
select 'disputes whose attempt is missing' as check_name, count(*) as problems
from public.accuracy_disputes d
where not exists (select 1 from public.accuracy_results r where r.id = d.result_id)
union all
select 'comments whose dispute is missing', count(*)
from public.accuracy_dispute_comments c
where not exists (select 1 from public.accuracy_disputes d where d.id = c.dispute_id)
union all
select 'duplicate live disputes for one row and side', count(*) from (
  select result_id, instance_id, side from public.accuracy_disputes
  where deleted_at is null group by 1, 2, 3 having count(*) > 1
) x;
