-- Verification for 009 (master versions). Run after 009.
-- Everything is read-only except the last block, which writes inside a transaction
-- and rolls it back.
-- 1. RLS and policies. Expected: rls_enabled = true, (no policies).
select c.relname as table_name,
       c.relrowsecurity as rls_enabled,
       coalesce(string_agg(p.polname, ', ' order by p.polname), '(no policies)') as policies
from pg_class c
join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
left join pg_policy p on p.polrelid = c.oid
where c.relname in ('accuracy_master_versions', 'accuracy_item_masters')
group by c.relname, c.relrowsecurity
order by c.relname;
-- 2. Triggers. Expected: 3 rows.
select tgname, tgrelid::regclass as on_table
from pg_trigger
where tgname in ('accuracy_master_before_trg', 'accuracy_master_after_trg',
  'accuracy_master_versions_guard_trg') and not tgisinternal
order by tgname;
-- 3. Problems. Every row should show problems = 0 (the first row 1 for the source column).
select 'source column exists (expect 1)' as check_name, count(*) as problems
from information_schema.columns
where table_schema = 'public' and table_name = 'accuracy_master_versions' and column_name = 'source'
union all
select 'source check constraint exists (expect 1)', count(*)
from pg_constraint
where conrelid = 'public.accuracy_master_versions'::regclass and contype = 'c'
  and pg_get_constraintdef(oid) ilike '%upload%' and pg_get_constraintdef(oid) ilike '%backfill%'
union all
select 'masters without a version row', count(*)
from public.accuracy_item_masters m
where not exists (
  select 1 from public.accuracy_master_versions v
  where v.item_id = m.item_id and v.version = m.version
)
union all
select 'backfill rows that are not version 1', count(*)
from public.accuracy_master_versions where source = 'backfill' and version <> 1
union all
select 'masters whose version differs from the newest version row', count(*)
from public.accuracy_item_masters m
where m.version <> (select max(v.version) from public.accuracy_master_versions v where v.item_id = m.item_id);
-- 4. Rolled-back upsert self-test. Expected: version_rows_after = version_rows_before + 1,
-- version_after = version_before + 1, newest_source = 'upload'. The data is rolled back.
begin;
create temp table _v009 on commit drop as
select m.item_id, m.version as version_before,
       (select count(*) from public.accuracy_master_versions v where v.item_id = m.item_id) as version_rows_before
from public.accuracy_item_masters m limit 1;
insert into public.accuracy_item_masters (item_id, master_json, file_name)
select item_id, master_json || ' ', file_name from public.accuracy_item_masters
where item_id = (select item_id from _v009)
on conflict (item_id) do update
  set master_json = excluded.master_json, file_name = excluded.file_name;
select t.item_id, t.version_before, m.version as version_after,
       t.version_rows_before,
       (select count(*) from public.accuracy_master_versions v where v.item_id = t.item_id) as version_rows_after,
       (select v.source from public.accuracy_master_versions v
         where v.item_id = t.item_id order by v.version desc limit 1) as newest_source
from _v009 t join public.accuracy_item_masters m on m.item_id = t.item_id;
rollback;
