-- Sports and category templates for the accuracy model (run in the LMS project
-- veswdkvgcwtzjkcpjaft). Nothing here is applied automatically.
-- Run after 007 (and 007a if the old draft was ever run). Safe to re-run.
-- Then run 008_verify.sql.
--
-- What changes
--   accuracy_sports        Aussie Rules, Soccer ... (key picks the grading profile)
--   accuracy_sport_stats   the stat list per sport: code, name, group
--                          (seeded below; stats-from-json adds codes found in a master)
--   accuracy_stat_categories become sport templates: sport_id + stat_codes.
--                          A template is defined once per sport and is shared by
--                          every round. round_id is kept as legacy_round_id and set
--                          to null, so deleting a round never deletes a template.
--                          The old `stats` label column is kept as it was.
--   accuracy_items         gain sport_id. The pair (category_id, sport_id) must match
--                          the template's (id, sport_id).
--   accuracy_results       gain sport_id and template_id: the sport and template used
--                          when graded. Older rows keep their stored stats_compared.
--
-- Existing data: categories become Aussie Rules templates unless their stats (or,
-- for a category with no stats, every item that uses it) are clearly soccer.
-- Categories with the same name in the same sport are merged into the oldest one
-- (this is what turns "Scoring" in Round 1, Round 2 ... into one template). Items
-- are repointed first. Nothing is dropped or truncated; the only DELETE removes a
-- duplicate template after it is proven to have no items. Read the NOTICE lines.
--
-- RLS stays as in 007: SELECT policies only, all writes go through server routes
-- using the service role after an admin check. accuracy_sports is readable by
-- admins and by learners with a path that uses an item of that sport.
-- accuracy_sport_stats is readable by admins only. The two JSON tables are
-- untouched (RLS on, no policies).
begin;

-- Guard A: 007 must have run.
do $$
begin
  if to_regclass('public.accuracy_stat_categories') is null
     or to_regclass('public.accuracy_items') is null
     or to_regclass('public.accuracy_rounds') is null
     or to_regclass('public.accuracy_results') is null then
    raise exception '008 aborted: run 007 first (accuracy tables are missing).';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'accuracy_items' and column_name = 'round_id'
  ) then
    raise exception '008 aborted: accuracy_items has no round_id; run 007a and 007 first.';
  end if;
end $$;

create table if not exists public.accuracy_sports (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  position integer not null default 0,
  created_at timestamptz not null default now()
);

insert into public.accuracy_sports (key, name, position)
select v.key, v.name, v.position
from (values ('aussie_rules', 'Aussie Rules', 0), ('soccer', 'Soccer', 1)) as v(key, name, position)
where not exists (select 1 from public.accuracy_sports s where s.key = v.key);

create table if not exists public.accuracy_sport_stats (
  id uuid primary key default gen_random_uuid(),
  sport_id uuid not null references public.accuracy_sports (id) on delete cascade,
  code text not null,
  name text not null,
  group_name text,
  created_at timestamptz not null default now()
);

create unique index if not exists accuracy_sport_stats_code_key
  on public.accuracy_sport_stats (sport_id, lower(code));

-- Seed stat lists. Re-running adds nothing and keeps codes added later.
insert into public.accuracy_sport_stats (sport_id, code, name, group_name)
select sp.id, v.code, v.name, v.group_name
from (values
    ('aussie_rules', 'kick', 'Effective Kick', 'Disposals'),
    ('aussie_rules', 'kickeffective', 'Effective Kick', 'Disposals'),
    ('aussie_rules', 'kickineffective', 'Ineffective Kick', 'Disposals'),
    ('aussie_rules', 'handball', 'Effective Handball', 'Disposals'),
    ('aussie_rules', 'handballeffective', 'Effective Handball', 'Disposals'),
    ('aussie_rules', 'handballineffective', 'Ineffective Handball', 'Disposals'),
    ('aussie_rules', 'handballreceive', 'Handball Receive', 'Disposals'),
    ('aussie_rules', 'kickin', 'Kick In', 'Disposals'),
    ('aussie_rules', 'markuncontested', 'Uncontested Mark', 'Marks'),
    ('aussie_rules', 'contestedmark', 'Contested Mark', 'Marks'),
    ('aussie_rules', 'interceptmark', 'Intercept Mark', 'Marks'),
    ('aussie_rules', 'markinside50deep', 'Mark i50 - Deep', 'Marks'),
    ('aussie_rules', 'markinside50shallow', 'Mark i50 - Shallow', 'Marks'),
    ('aussie_rules', 'Goal', 'Shot', 'Scoring'),
    ('aussie_rules', 'behind', 'Behind', 'Scoring'),
    ('aussie_rules', 'rushedbehind', 'Rushed Behind', 'Scoring'),
    ('aussie_rules', 'setshot', 'Set Shot', 'Scoring'),
    ('aussie_rules', 'shotinplay', 'Shot in Play', 'Scoring'),
    ('aussie_rules', 'inside50', 'Shallow I50', 'Scoring'),
    ('aussie_rules', 'shallowinside50', 'Shallow I50', 'Scoring'),
    ('aussie_rules', 'deepinside50', 'Deep I50', 'Scoring'),
    ('aussie_rules', 'rebound50', 'Rebound 50 - Shallow', 'Scoring'),
    ('aussie_rules', 'rebound50shallow', 'Rebound 50 - Shallow', 'Scoring'),
    ('aussie_rules', 'rebound50deep', 'Rebound 50 - Deep', 'Scoring'),
    ('aussie_rules', 'Clearance', 'Clearance', 'Ruck and clearance'),
    ('aussie_rules', 'hitout', 'Hit Out', 'Ruck and clearance'),
    ('aussie_rules', 'hitoutadvantage', 'Hit Out to Advantage', 'Ruck and clearance'),
    ('aussie_rules', 'gatherhitout', 'Contested Gather', 'Ruck and clearance'),
    ('aussie_rules', 'gatherruck', 'Ruck Gather', 'Ruck and clearance'),
    ('aussie_rules', 'gather', 'Gather', 'Ruck and clearance'),
    ('aussie_rules', 'hardballget', 'Hard Ball Get', 'Possession'),
    ('aussie_rules', 'looseballget', 'Loose Ball Get', 'Possession'),
    ('aussie_rules', 'possessionintercept', 'Intercept Possession', 'Possession'),
    ('aussie_rules', 'turnover', 'Turnover', 'Possession'),
    ('aussie_rules', 'bounce', 'Bounce', 'Possession'),
    ('aussie_rules', 'TackleEffective', 'Tackle Eff', 'Defence'),
    ('aussie_rules', 'TackleIneffective', 'Tackle Ineff', 'Defence'),
    ('aussie_rules', 'pressureact', 'Pressure Act', 'Defence'),
    ('aussie_rules', 'chase', 'Chase', 'Defence'),
    ('aussie_rules', 'spoil', 'Spoil', 'Defence'),
    ('aussie_rules', 'smother', 'Smother', 'Defence'),
    ('aussie_rules', 'Block', 'Block', 'Defence'),
    ('aussie_rules', 'knockon', 'Knock On', 'Defence'),
    ('aussie_rules', 'free_trip', 'Trip', 'Free kicks'),
    ('aussie_rules', 'free_highcontact', 'High contact', 'Free kicks'),
    ('aussie_rules', 'free_holdingtheball', 'Holding the ball', 'Free kicks'),
    ('aussie_rules', 'free_holdingtheman', 'Holding the man', 'Free kicks'),
    ('aussie_rules', 'free_incorrectdisposal', 'Incorrect Disposal', 'Free kicks'),
    ('aussie_rules', 'free_pushinback', 'Push in the back', 'Free kicks'),
    ('aussie_rules', 'free_kickingindanger', 'Kicking in danger', 'Free kicks'),
    ('aussie_rules', 'free_ruckinfringement', 'Ruck Infringement', 'Free kicks'),
    ('aussie_rules', 'free_choppingthearm', 'Chopping the arm', 'Free kicks'),
    ('aussie_rules', 'free_otherfree', 'Other Free Kick', 'Free kicks'),
    ('aussie_rules', 'outonthefull', 'Out on the full', 'Other'),
    ('aussie_rules', 'outofbounds', 'Out of Bounds', 'Other'),
    ('aussie_rules', '50mpenalty', '50m Penalty', 'Other'),
    ('soccer', 'ShortPassEffective', 'Short Passes Successful', 'Passing'),
    ('soccer', 'ShortPassIneffective', 'Short Passes Unsuccessful', 'Passing'),
    ('soccer', 'LongPassEffective', 'Long Passes Successful', 'Passing'),
    ('soccer', 'LongPassIneffective', 'Long Passes Unsuccessful', 'Passing'),
    ('soccer', 'ThroughBallEffective', 'Through Balls Successful', 'Passing'),
    ('soccer', 'ThroughBallIneffective', 'Through Balls Unsuccessful', 'Passing'),
    ('soccer', 'CrossEffective', 'Crosses Successful', 'Passing'),
    ('soccer', 'CrossIneffective', 'Crosses Unsuccesful', 'Passing'),
    ('soccer', 'Cross', 'Crosses', 'Passing'),
    ('soccer', 'ThroughBall', 'Through Balls', 'Passing'),
    ('soccer', 'FreeKickPass', 'Free Kick Passes', 'Passing'),
    ('soccer', 'Carry', 'Carries', 'Passing'),
    ('soccer', 'Touch', 'Touch', 'Passing'),
    ('soccer', 'Header', 'Header', 'General Play'),
    ('soccer', 'Corner', 'Corners', 'Event'),
    ('soccer', 'ThrowIn', 'Throw Ins', 'Event'),
    ('soccer', 'KickOff', 'Kick Offs', 'Event'),
    ('soccer', 'DribbleEffective', 'Dribbles Successful', 'General Play'),
    ('soccer', 'DribbleIneffective', 'Dribbles Unsuccessful', 'General Play'),
    ('soccer', 'TackleEffective', 'Tackles Successful', 'General Play'),
    ('soccer', 'TackleIneffective', 'Tackles Unsuccessful', 'General Play'),
    ('soccer', 'BallRecovery', 'Ball Recoverys', 'General Play'),
    ('soccer', 'Clearance', 'Clearances', 'General Play'),
    ('soccer', 'Interception', 'Intercepts', 'General Play'),
    ('soccer', 'Intercept', 'Intercepts', 'General Play'),
    ('soccer', 'AerialWin', 'Aerial Wins', 'General Play'),
    ('soccer', 'AerialLoss', 'Aerial Losses', 'General Play'),
    ('soccer', 'GroundDuelWin', 'Ground Duels Won', 'General Play'),
    ('soccer', 'GroundDuelLoss', 'Ground Duels Lost', 'General Play'),
    ('soccer', 'Foul', 'Fouls', 'General Play'),
    ('soccer', 'FoulDrawn', 'Fouls Drawn', 'General Play'),
    ('soccer', 'Offside', 'Offsides', 'General Play'),
    ('soccer', 'Save', 'Saves', 'Goal Keeper'),
    ('soccer', 'Block', 'Blocks', 'Goal Keeper'),
    ('soccer', 'Punch', 'Punches', 'Goal Keeper'),
    ('soccer', 'Claimed', 'Claims', 'Goal Keeper'),
    ('soccer', 'Rebound', 'Rebound', 'Goal Keeper'),
    ('soccer', 'KeeperThrowSuccessful', 'Keeper Throws Successful', 'Goal Keeper'),
    ('soccer', 'KeeperThrowUnsuccessful', 'Keeper Throws Unsuccessful', 'Goal Keeper'),
    ('soccer', 'GoalKickSuccessful', 'Goal Kicks Successful', 'Goal Keeper'),
    ('soccer', 'GoalKickUnsuccessful', 'Goal Kicks Unsuccessful', 'Goal Keeper'),
    ('soccer', 'ShotOffTarget', 'Shots Off Target', 'Shots'),
    ('soccer', 'ShotSaved', 'Shots Saved', 'Shots'),
    ('soccer', 'ShotBlocked', 'Shots Blocked', 'Shots'),
    ('soccer', 'FreeKickShot', 'Free Kick Shots', 'Shots'),
    ('soccer', 'Goal', 'Goals', 'Shots')
) as v(sport_key, code, name, group_name)
join public.accuracy_sports sp on sp.key = v.sport_key
where not exists (
  select 1 from public.accuracy_sport_stats s
  where s.sport_id = sp.id and lower(s.code) = lower(v.code)
);

alter table public.accuracy_stat_categories
  add column if not exists sport_id uuid references public.accuracy_sports (id),
  add column if not exists stat_codes text[] not null default '{}',
  add column if not exists legacy_round_id uuid;

alter table public.accuracy_items
  add column if not exists sport_id uuid references public.accuracy_sports (id);

alter table public.accuracy_results
  add column if not exists sport_id uuid references public.accuracy_sports (id),
  add column if not exists template_id uuid references public.accuracy_stat_categories (id) on delete set null;

-- Backfill the sport and stat codes of existing categories (rows without a sport only).
do $$
declare
  afl_id uuid;
  soccer_id uuid;
  cat record;
  chosen uuid;
  looks_soccer boolean;
  unmapped integer;
  total_unmapped integer := 0;
  n_soccer integer := 0;
  n_afl integer := 0;
begin
  select id into afl_id from public.accuracy_sports where key = 'aussie_rules';
  select id into soccer_id from public.accuracy_sports where key = 'soccer';
  for cat in
    select id, name, stats from public.accuracy_stat_categories where sport_id is null
  loop
    if cardinality(cat.stats) > 0 then
      looks_soccer :=
        not exists (
          select 1 from unnest(cat.stats) x
          where not exists (
            select 1 from public.accuracy_sport_stats s
            where s.sport_id = soccer_id and (lower(s.code) = lower(x) or lower(s.name) = lower(x))
          )
        )
        and not exists (
          select 1 from unnest(cat.stats) x
          join public.accuracy_sport_stats s
            on s.sport_id = afl_id and (lower(s.code) = lower(x) or lower(s.name) = lower(x))
        );
    else
      looks_soccer :=
        exists (select 1 from public.accuracy_items i where i.category_id = cat.id)
        and not exists (
          select 1 from public.accuracy_items i
          where i.category_id = cat.id
            and not (
              coalesce(i.video_url, '') ~* '/soccer/'
              or exists (
                select 1 from public.accuracy_item_masters m
                where m.item_id = i.id
                  and m.master_json ~ 'statTypeCode"\s*:\s*"(ShortPass|Carry|Dribble|ThroughBall|Cross)'
              )
            )
        );
    end if;
    chosen := case when looks_soccer then soccer_id else afl_id end;
    if looks_soccer then n_soccer := n_soccer + 1; else n_afl := n_afl + 1; end if;

    select count(*) into unmapped
    from unnest(cat.stats) x
    where not exists (
      select 1 from public.accuracy_sport_stats s
      where s.sport_id = chosen and (lower(s.code) = lower(x) or lower(s.name) = lower(x))
    );
    total_unmapped := total_unmapped + unmapped;

    update public.accuracy_stat_categories c
       set sport_id = chosen,
           stat_codes = coalesce((
             select array_agg(distinct s.code order by s.code)
             from unnest(cat.stats) x
             join public.accuracy_sport_stats s
               on s.sport_id = chosen and (lower(s.code) = lower(x) or lower(s.name) = lower(x))
           ), '{}')
     where c.id = cat.id;
  end loop;
  raise notice '008: % categories set to Aussie Rules, % to Soccer', n_afl, n_soccer;
  if total_unmapped > 0 then
    raise notice '008: % legacy stat names could not be mapped to a stat code; re-pick them in the template', total_unmapped;
  end if;
end $$;

-- Merge templates with the same sport and name (the per-round copies).
do $$
declare
  dup record;
  canon_codes text[];
  dup_codes text[];
  n_merged integer := 0;
begin
  for dup in
    select id, name, canonical_id
    from (
      select c.id, c.name,
             first_value(c.id) over (
               partition by c.sport_id, lower(c.name) order by c.created_at, c.id
             ) as canonical_id
      from public.accuracy_stat_categories c
      where c.sport_id is not null
    ) q
    where q.id <> q.canonical_id
  loop
    select stat_codes into canon_codes from public.accuracy_stat_categories where id = dup.canonical_id;
    select stat_codes into dup_codes from public.accuracy_stat_categories where id = dup.id;
    if not (canon_codes <@ dup_codes and dup_codes <@ canon_codes) then
      raise notice '008: template "%" had different stats in different rounds; the union was kept', dup.name;
    end if;
    update public.accuracy_stat_categories
       set stat_codes = coalesce((
             select array_agg(distinct x order by x) from unnest(canon_codes || dup_codes) x
           ), '{}')
     where id = dup.canonical_id;
    update public.accuracy_items set category_id = dup.canonical_id where category_id = dup.id;
    -- Guard B: never delete a template that an item still uses.
    if exists (select 1 from public.accuracy_items where category_id = dup.id) then
      raise exception '008 aborted: items still use duplicate template % (%)', dup.name, dup.id;
    end if;
    delete from public.accuracy_stat_categories where id = dup.id;
    n_merged := n_merged + 1;
  end loop;
  raise notice '008: % duplicate templates merged into the oldest one of the same sport and name', n_merged;
end $$;

-- Templates no longer belong to a round. Keep the old link, then clear it.
update public.accuracy_stat_categories
   set legacy_round_id = round_id
 where legacy_round_id is null and round_id is not null;

alter table public.accuracy_stat_categories alter column round_id drop not null;

update public.accuracy_stat_categories set round_id = null where round_id is not null;

create unique index if not exists accuracy_stat_categories_sport_name_key
  on public.accuracy_stat_categories (sport_id, lower(name));

-- Guard C: every template has a sport.
do $$
begin
  if exists (select 1 from public.accuracy_stat_categories where sport_id is null) then
    raise exception '008 aborted: some categories have no sport';
  end if;
end $$;

alter table public.accuracy_stat_categories alter column sport_id set not null;

-- Item sport: the template's sport; items without a template (golden, practice)
-- are soccer when the video or master looks soccer, else Aussie Rules.
do $$
declare
  afl_id uuid;
  soccer_id uuid;
  clash text;
begin
  select id into afl_id from public.accuracy_sports where key = 'aussie_rules';
  select id into soccer_id from public.accuracy_sports where key = 'soccer';
  select string_agg(i.title, ', ') into clash
  from public.accuracy_items i
  join public.accuracy_stat_categories c on c.id = i.category_id
  where i.sport_id is null
    and (coalesce(i.video_url, '') ~* '/soccer/') <> (c.sport_id = soccer_id)
    and coalesce(i.video_url, '') <> '';
  if clash is not null then
    raise notice '008: the template sport wins for these items, check them: %', clash;
  end if;
  update public.accuracy_items i
     set sport_id = c.sport_id
    from public.accuracy_stat_categories c
   where i.sport_id is null and i.category_id = c.id;
  update public.accuracy_items i
     set sport_id = case
           when coalesce(i.video_url, '') ~* '/soccer/'
             or exists (
               select 1 from public.accuracy_item_masters m
               where m.item_id = i.id
                 and m.master_json ~ 'statTypeCode"\s*:\s*"(ShortPass|Carry|Dribble|ThroughBall|Cross)'
             )
           then soccer_id else afl_id end
   where i.sport_id is null;
  -- Guard D: every item has a sport.
  if exists (select 1 from public.accuracy_items where sport_id is null) then
    raise exception '008 aborted: some items have no sport';
  end if;
end $$;

alter table public.accuracy_items alter column sport_id set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'accuracy_stat_categories_id_sport_key') then
    alter table public.accuracy_stat_categories
      add constraint accuracy_stat_categories_id_sport_key unique (id, sport_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'accuracy_items_category_sport_fk') then
    alter table public.accuracy_items
      add constraint accuracy_items_category_sport_fk
      foreign key (category_id, sport_id)
      references public.accuracy_stat_categories (id, sport_id);
  end if;
end $$;

alter table public.accuracy_sports enable row level security;
alter table public.accuracy_sport_stats enable row level security;

drop policy if exists "accuracy_sports select" on public.accuracy_sports;
create policy "accuracy_sports select" on public.accuracy_sports
  for select to authenticated
  using (
    exists (
      select 1
      from public.accuracy_items i
      join public.path_accuracy_steps s on s.item_id = i.id
      join public.learning_path_assignments a on a.path_id = s.path_id
      where i.sport_id = accuracy_sports.id and a.user_id = auth.uid()
    )
    or exists (
      select 1 from public.user_roles r
      where r.user_id = auth.uid() and r.role in ('admin', 'super_admin')
    )
  );

drop policy if exists "accuracy_sport_stats select" on public.accuracy_sport_stats;
create policy "accuracy_sport_stats select" on public.accuracy_sport_stats
  for select to authenticated
  using (
    exists (
      select 1 from public.user_roles r
      where r.user_id = auth.uid() and r.role in ('admin', 'super_admin')
    )
  );

do $$
declare
  n_sports integer;
  n_stats text;
  n_templates integer;
  n_items integer;
  n_legacy_results integer;
begin
  select count(*) into n_sports from public.accuracy_sports;
  select string_agg(sp.key || '=' || (select count(*) from public.accuracy_sport_stats s where s.sport_id = sp.id), ', ' order by sp.position)
    into n_stats from public.accuracy_sports sp;
  select count(*) into n_templates from public.accuracy_stat_categories;
  select count(*) into n_items from public.accuracy_items;
  select count(*) into n_legacy_results from public.accuracy_results where sport_id is null;
  raise notice '008 done: % sports, stats per sport (%), % templates, % items, % earlier results without a sport (they keep their stored stats)',
    n_sports, n_stats, n_templates, n_items, n_legacy_results;
end $$;

commit;