-- Master versions for accuracy items (run in the LMS project veswdkvgcwtzjkcpjaft).
-- Nothing here is applied automatically. Run after 008. Safe to re-run.
-- Then run 009_verify.sql.
--
-- What changes
--   accuracy_master_versions  one immutable row per master content version of an item.
--                             RLS on, no policies: only the service role reads or writes it.
--   accuracy_item_masters     gains `version`. Triggers bump it whenever master_json changes
--                             and write the version row, so the existing upserts in
--                             items/route.ts and bulk/route.ts need no change.
--   accuracy_master_versions_guard  keeps version content immutable. Only created_by,
--                             reason, source_dispute_id and source (upload -> edit, once)
--                             may change.
-- Existing masters get a version 1 row with source = 'backfill'.
begin;
-- Guard: 008 must have run.
do $$
begin
  if to_regclass('public.accuracy_sports') is null
     or to_regclass('public.accuracy_item_masters') is null
     or to_regclass('public.accuracy_results') is null then
    raise exception '009 aborted: run 008 first (accuracy tables are missing).';
  end if;
end $$;
create table if not exists public.accuracy_master_versions (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.accuracy_items (id) on delete cascade,
  version integer not null,
  file_name text not null,
  master_json text not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  reason text,
  source_dispute_id bigint,
  source text not null default 'upload' check (source in ('upload', 'edit', 'backfill')),
  unique (item_id, version)
);
alter table public.accuracy_master_versions enable row level security;
-- No policies: service role only, like accuracy_item_masters.
alter table public.accuracy_item_masters
  add column if not exists version integer not null default 1;
-- BEFORE trigger: decides the version number.
create or replace function public.accuracy_master_before()
returns trigger
language plpgsql
as $$
begin
  if TG_OP = 'INSERT' then
    new.version := 1;
  elsif TG_OP = 'UPDATE' then
    if new.master_json is distinct from old.master_json then
      new.version := old.version + 1;
    else
      new.version := old.version;
    end if;
  end if;
  return new;
end;
$$;
-- AFTER trigger: writes the version row.
create or replace function public.accuracy_master_after()
returns trigger
language plpgsql
as $$
begin
  insert into public.accuracy_master_versions (item_id, version, file_name, master_json, created_by)
  values (new.item_id, new.version, new.file_name, new.master_json, new.uploaded_by)
  on conflict (item_id, version) do nothing;
  return new;
end;
$$;
-- Content of a version never changes.
create or replace function public.accuracy_master_versions_guard()
returns trigger
language plpgsql
as $$
begin
  if new.master_json is distinct from old.master_json
     or new.version is distinct from old.version
     or new.item_id is distinct from old.item_id
     or new.file_name is distinct from old.file_name
     or new.created_at is distinct from old.created_at then
    raise exception 'accuracy_master_versions content is immutable';
  end if;
  if new.source is distinct from old.source
     and not (old.source = 'upload' and new.source = 'edit') then
    raise exception 'accuracy_master_versions.source may only change from upload to edit';
  end if;
  return new;
end;
$$;
drop trigger if exists accuracy_master_before_trg on public.accuracy_item_masters;
create trigger accuracy_master_before_trg
  before insert or update on public.accuracy_item_masters
  for each row execute function public.accuracy_master_before();
drop trigger if exists accuracy_master_after_trg on public.accuracy_item_masters;
create trigger accuracy_master_after_trg
  after insert or update on public.accuracy_item_masters
  for each row execute function public.accuracy_master_after();
drop trigger if exists accuracy_master_versions_guard_trg on public.accuracy_master_versions;
create trigger accuracy_master_versions_guard_trg
  before update on public.accuracy_master_versions
  for each row execute function public.accuracy_master_versions_guard();
-- Backfill: version 1 for every master that has no version row yet.
insert into public.accuracy_master_versions (item_id, version, file_name, master_json, created_by, created_at, source)
select m.item_id, m.version, m.file_name, m.master_json, m.uploaded_by, m.uploaded_at, 'backfill'
from public.accuracy_item_masters m
where not exists (
  select 1 from public.accuracy_master_versions v
  where v.item_id = m.item_id and v.version = m.version
);
commit;
