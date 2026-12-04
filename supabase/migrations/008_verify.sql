-- Verification for 008 (sports and category templates). Read-only. Run after 008.

-- 1. RLS and policies. Expected: 10 rows, rls_enabled = true everywhere.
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
where c.relname in ('accuracy_sports', 'accuracy_sport_stats', 'accuracy_rounds',
  'accuracy_stat_categories', 'accuracy_items', 'accuracy_item_masters',
  'path_accuracy_steps', 'accuracy_results', 'accuracy_result_files',
  'path_step_progress')
group by c.relname, c.relrowsecurity
order by c.relname;

-- 2. Problems. Every row here should show problems = 0.
select 'categories without a sport' as check_name, count(*) as problems
from public.accuracy_stat_categories where sport_id is null
union all
select 'items without a sport', count(*) from public.accuracy_items where sport_id is null
union all
select 'items whose sport differs from their template sport', count(*)
from public.accuracy_items i
join public.accuracy_stat_categories c on c.id = i.category_id
where i.sport_id <> c.sport_id
union all
select 'duplicate templates (same sport and name)', count(*) from (
  select sport_id, lower(name) from public.accuracy_stat_categories
  group by sport_id, lower(name) having count(*) > 1
) d
union all
select 'templates still linked to a round', count(*)
from public.accuracy_stat_categories where round_id is not null
union all
select 'template codes not in the sport stat list', count(*)
from public.accuracy_stat_categories c
cross join lateral unnest(c.stat_codes) x
where not exists (
  select 1 from public.accuracy_sport_stats s
  where s.sport_id = c.sport_id and lower(s.code) = lower(x)
);

-- 3. The template codes that are not in the sport stat list (expected: no rows).
select c.name as template, sp.name as sport, x as unknown_code
from public.accuracy_stat_categories c
join public.accuracy_sports sp on sp.id = c.sport_id
cross join lateral unnest(c.stat_codes) x
where not exists (
  select 1 from public.accuracy_sport_stats s
  where s.sport_id = c.sport_id and lower(s.code) = lower(x)
);

-- 4. Stat list size per sport. Expected: aussie_rules = 56, soccer = 46
-- (more once stats-from-json has added codes).
select sp.key, sp.name, count(s.id) as stats
from public.accuracy_sports sp
left join public.accuracy_sport_stats s on s.sport_id = sp.id
group by sp.key, sp.name, sp.position
order by sp.position;

-- 5. Templates and the number of stats and items each has.
select sp.name as sport, c.name as template, cardinality(c.stat_codes) as stats,
       (select count(*) from public.accuracy_items i where i.category_id = c.id) as items
from public.accuracy_stat_categories c
join public.accuracy_sports sp on sp.id = c.sport_id
order by sp.position, c.position, c.name;