-- Coding tool fetch support (run in the LMS project veswdkvgcwtzjkcpjaft). Nothing here is
-- applied automatically. Run after 011. Safe to re-run. Then run 012_verify.sql.
--
--   accuracy_items.match_slug   universal fixture id, pd-<number>-<number>, used to match
--                               a coding tool session to an item.
--   accuracy_coder_ids          maps an LMS user to their coding tool user id.
--
-- Why a separate table and not a column on public.profiles: 003_profile_location.sql
-- documents that the SQL editor cannot alter public.profiles ("must be owner of table"),
-- so a profiles column could fail for the user.
--
-- RLS: enabled on accuracy_coder_ids with no policies. Only the service role reads and
-- writes it (same approach as 009).
begin;
do $$
begin
  if to_regclass('public.accuracy_disputes') is null then
    raise exception '012 aborted: run 011 first';
  end if;
end $$;
alter table public.accuracy_items add column if not exists match_slug text;
alter table public.accuracy_items drop constraint if exists accuracy_items_match_slug_check;
alter table public.accuracy_items add constraint accuracy_items_match_slug_check
  check (match_slug is null or match_slug ~ '^pd-[0-9]+-[0-9]+$');
create table if not exists public.accuracy_coder_ids (
  user_id uuid primary key references auth.users (id) on delete cascade,
  coding_tool_user_id text not null check (length(coding_tool_user_id) between 1 and 100),
  updated_at timestamptz not null default now()
);
create unique index if not exists accuracy_coder_ids_tool_user_key
  on public.accuracy_coder_ids (coding_tool_user_id);
alter table public.accuracy_coder_ids enable row level security;
commit;
