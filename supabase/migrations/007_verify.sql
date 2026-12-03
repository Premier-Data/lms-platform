-- Verification for the accuracy model. Read-only. Run after 007a and 007.
-- Expected: 8 rows, rls_enabled = true on every row.
-- accuracy_item_masters and accuracy_result_files show (no policies).
-- Every other table shows SELECT policies only.
select c.relname as table_name,
       c.relrowsecurity as rls_enabled,
       coalesce(string_agg(p.polname || ' (' ||
         case p.polcmd when 'r' then 'SELECT' when 'a' then 'INSERT'
           when 'w' then 'UPDATE' when 'd' then 'DELETE' else 'ALL' end || ')',
         ', ' order by p.polname), '(no policies)') as policies
from pg_class c
join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
left join pg_policy p on p.polrelid = c.oid
where c.relname in ('accuracy_rounds', 'accuracy_stat_categories',
  'accuracy_items', 'accuracy_item_masters', 'path_accuracy_steps',
  'accuracy_results', 'accuracy_result_files', 'path_step_progress')
group by c.relname, c.relrowsecurity
order by c.relname;
-- New shape check. Expected: item_id present, kind and title absent.
select column_name
from information_schema.columns
where table_schema = 'public' and table_name = 'path_accuracy_steps'
order by ordinal_position;
