-- Accuracy library and learning path steps (run in the LMS project
-- veswdkvgcwtzjkcpjaft). Nothing here is applied automatically.
-- If the earlier draft of 007 was run, run 007a_convert_old_accuracy_draft.sql
-- first (create table if not exists does not upgrade the old tables). This file
-- is safe to re-run. Then run 007_verify.sql.
--
-- Accuracy items (specific stat check, golden game, practice game) are a
-- reusable library built in the Accuracy Builder. A learning path is an ordered
-- assembly of courses and library items. A supervisor (admin or super_admin)
-- uploads the master JSON on the item and grades each learner's JSON against
-- the path step on the server; the graded result is stored per learner.
--
--   accuracy_rounds           Round 1, Round 2 ... (library-wide)
--   accuracy_stat_categories  named stat groups inside a round
--   accuracy_items            library item: kind, title, round/category, video
--   accuracy_item_masters     master JSON per item (server only, no policies)
--   path_accuracy_steps       an item placed in a path after a course position
--   accuracy_results          one row per graded attempt (accuracy is a 0..1
--                             fraction, as returned by the grading code)
--   accuracy_result_files     learner JSON per attempt (server only, no policies)
--   path_step_progress        admin sign-off / clear per learner and step
--
-- Access: learners can only SELECT their own results and progress, plus the
-- items, rounds, categories and steps of paths assigned to them. Admins can
-- SELECT everything. There are no insert/update/delete policies: all writes go
-- through server routes using the service role after an admin check. The two
-- JSON tables have RLS enabled and no policies, so only the service role can
-- read them.
--
-- NOTE: as with 001-004, the SQL Editor may lack owner rights. If so, create
-- the tables in the Table Editor from the columns below and add the policies.
create table if not exists public.accuracy_rounds (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists accuracy_rounds_position_idx
  on public.accuracy_rounds (position);
create table if not exists public.accuracy_stat_categories (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.accuracy_rounds (id) on delete cascade,
  name text not null,
  stats text[] not null default '{}',
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists accuracy_stat_categories_round_idx
  on public.accuracy_stat_categories (round_id, position);
-- round_id / category_id use the default NO ACTION delete rule on purpose:
-- deleting a round or category that still has items is refused instead of
-- silently deleting items.
create table if not exists public.accuracy_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null
    check (kind in ('specific_stats', 'golden_accuracy', 'practice')),
  title text not null,
  round_id uuid references public.accuracy_rounds (id),
  category_id uuid references public.accuracy_stat_categories (id),
  video_url text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint accuracy_items_specific_has_category
    check (kind <> 'specific_stats' or (round_id is not null and category_id is not null))
);
create index if not exists accuracy_items_kind_idx
  on public.accuracy_items (kind, created_at);
create table if not exists public.accuracy_item_masters (
  item_id uuid primary key references public.accuracy_items (id) on delete cascade,
  file_name text not null,
  master_json text not null,
  uploaded_by uuid,
  uploaded_at timestamptz not null default now()
);
-- item_id uses NO ACTION: an item that is in a path cannot be deleted.
-- Deleting a whole path still works (path cascade removes its steps).
create table if not exists public.path_accuracy_steps (
  id uuid primary key default gen_random_uuid(),
  path_id uuid not null references public.learning_paths (id) on delete cascade,
  item_id uuid not null references public.accuracy_items (id),
  -- The step sits after the course whose learning_path_courses.position equals
  -- this value. -1 means before the first course.
  after_course_position integer not null default -1 check (after_course_position >= -1),
  seq integer not null default 0,
  pass_mark integer,                      -- reserved, not used yet
  created_at timestamptz not null default now(),
  unique (path_id, item_id)
);
create index if not exists path_accuracy_steps_path_idx
  on public.path_accuracy_steps (path_id, after_course_position, seq);
create index if not exists path_accuracy_steps_item_idx
  on public.path_accuracy_steps (item_id);
create table if not exists public.accuracy_results (
  id uuid primary key default gen_random_uuid(),
  step_id uuid not null references public.path_accuracy_steps (id) on delete cascade,
  user_id uuid not null,
  graded_by uuid,
  created_at timestamptz not null default now(),
  master_file_name text,                  -- master used for this grading
  learner_file_name text,
  tolerance double precision not null default 3,
  accuracy double precision not null default 0,   -- 0..1 fraction
  master_total integer not null default 0,
  analyst_total integer not null default 0,
  exact integer not null default 0,
  wrong_stat integer not null default 0,
  wrong_player integer not null default 0,
  wrong_team integer not null default 0,
  missed integer not null default 0,
  extra integer not null default 0,
  avg_time_drift double precision,
  category_breakdown jsonb not null default '{}'::jsonb,
  team_breakdown jsonb not null default '{}'::jsonb,
  stats_compared text[] not null default '{}'
);
create index if not exists accuracy_results_user_step_idx
  on public.accuracy_results (user_id, step_id, created_at);
create index if not exists accuracy_results_step_idx
  on public.accuracy_results (step_id);

create table if not exists public.accuracy_result_files (
  result_id uuid primary key references public.accuracy_results (id) on delete cascade,
  learner_json text not null
);

create table if not exists public.path_step_progress (
  id uuid primary key default gen_random_uuid(),
  step_id uuid not null references public.path_accuracy_steps (id) on delete cascade,
  user_id uuid not null,
  signed_off_by uuid,
  signed_off_at timestamptz,
  cleared_at timestamptz,
  note text,
  unique (step_id, user_id)
);

alter table public.accuracy_rounds enable row level security;
alter table public.accuracy_stat_categories enable row level security;
alter table public.accuracy_items enable row level security;
alter table public.accuracy_item_masters enable row level security;
alter table public.path_accuracy_steps enable row level security;
alter table public.accuracy_results enable row level security;
alter table public.accuracy_result_files enable row level security;
alter table public.path_step_progress enable row level security;
-- Structure: only what is in paths assigned to the learner, and admins.
drop policy if exists "path_accuracy_steps select" on public.path_accuracy_steps;
create policy "path_accuracy_steps select" on public.path_accuracy_steps
  for select to authenticated
  using (
    exists (
      select 1 from public.learning_path_assignments a
      where a.path_id = path_accuracy_steps.path_id and a.user_id = auth.uid()
    )
    or exists (
      select 1 from public.user_roles r
      where r.user_id = auth.uid() and r.role in ('admin', 'super_admin')
    )
  );
drop policy if exists "accuracy_items select" on public.accuracy_items;
create policy "accuracy_items select" on public.accuracy_items
  for select to authenticated
  using (
    exists (
      select 1
      from public.path_accuracy_steps s
      join public.learning_path_assignments a on a.path_id = s.path_id
      where s.item_id = accuracy_items.id and a.user_id = auth.uid()
    )
    or exists (
      select 1 from public.user_roles r
      where r.user_id = auth.uid() and r.role in ('admin', 'super_admin')
    )
  );
drop policy if exists "accuracy_rounds select" on public.accuracy_rounds;
create policy "accuracy_rounds select" on public.accuracy_rounds
  for select to authenticated
  using (
    exists (
      select 1
      from public.accuracy_items i
      join public.path_accuracy_steps s on s.item_id = i.id
      join public.learning_path_assignments a on a.path_id = s.path_id
      where i.round_id = accuracy_rounds.id and a.user_id = auth.uid()
    )
    or exists (
      select 1 from public.user_roles r
      where r.user_id = auth.uid() and r.role in ('admin', 'super_admin')
    )
  );
drop policy if exists "accuracy_stat_categories select" on public.accuracy_stat_categories;
create policy "accuracy_stat_categories select" on public.accuracy_stat_categories
  for select to authenticated
  using (
    exists (
      select 1
      from public.accuracy_items i
      join public.path_accuracy_steps s on s.item_id = i.id
      join public.learning_path_assignments a on a.path_id = s.path_id
      where i.category_id = accuracy_stat_categories.id and a.user_id = auth.uid()
    )
    or exists (
      select 1 from public.user_roles r
      where r.user_id = auth.uid() and r.role in ('admin', 'super_admin')
    )
  );
-- Results and progress: own rows for learners, all rows for admins.
drop policy if exists "accuracy_results select" on public.accuracy_results;
create policy "accuracy_results select" on public.accuracy_results
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.user_roles r
      where r.user_id = auth.uid() and r.role in ('admin', 'super_admin')
    )
  );
drop policy if exists "path_step_progress select" on public.path_step_progress;
create policy "path_step_progress select" on public.path_step_progress
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.user_roles r
      where r.user_id = auth.uid() and r.role in ('admin', 'super_admin')
    )
  );
-- accuracy_item_masters and accuracy_result_files: RLS on, no policies.