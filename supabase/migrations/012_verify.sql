-- Verification for 012 (coding tool fetch). Read-only. Run after 012.
-- 1. RLS and policies. Expected: rls_enabled = true, (no policies).
select c.relname as table_name,
       c.relrowsecurity as rls_enabled,
       coalesce(string_agg(p.polname, ', ' order by p.polname), '(no policies)') as policies
from pg_class c
join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
left join pg_policy p on p.polrelid = c.oid
where c.relname = 'accuracy_coder_ids'
group by c.relname, c.relrowsecurity;
-- 2. Unique index. Expected: 1 row.
select indexname, indexdef from pg_indexes
where schemaname = 'public' and tablename = 'accuracy_coder_ids'
  and indexname = 'accuracy_coder_ids_tool_user_key';
-- 3. Checks. Expected: 1 for the first two, 0 for the rest.
select 'match_slug column exists (expect 1)' as check_name, count(*) as problems
from information_schema.columns
where table_schema = 'public' and table_name = 'accuracy_items' and column_name = 'match_slug'
union all
select 'match_slug check constraint exists (expect 1)', count(*)
from pg_constraint
where conrelid = 'public.accuracy_items'::regclass and contype = 'c'
  and conname = 'accuracy_items_match_slug_check'
union all
select 'items whose match_slug violates the pattern', count(*)
from public.accuracy_items
where match_slug is not null and match_slug !~ '^pd-[0-9]+-[0-9]+$'
union all
select 'duplicate coding_tool_user_id', count(*) from (
  select coding_tool_user_id from public.accuracy_coder_ids
  group by 1 having count(*) > 1
) x;
