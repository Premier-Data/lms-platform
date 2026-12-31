-- Verification for 016 (path courses missing from assigned learners). Read-only.
-- Run before 016 to preview and after to confirm.
-- 1. Missing (learner, course) pairs. Expected after 016: 0.
select count(*) as missing_pairs
from public.learning_path_assignments lpa
join public.learning_path_courses lpc on lpc.path_id = lpa.path_id
join public.profiles pr on pr.id = lpa.user_id
where not exists (
  select 1 from public.course_assignments ca
  where ca.course_id = lpc.course_id and ca.user_id = lpa.user_id
);
-- 2. Missing pairs per path. Expected after 016: no rows.
select lp.title, lpa.user_id, count(*) as missing_courses
from public.learning_path_assignments lpa
join public.learning_paths lp on lp.id = lpa.path_id
join public.learning_path_courses lpc on lpc.path_id = lpa.path_id
join public.profiles pr on pr.id = lpa.user_id
where not exists (
  select 1 from public.course_assignments ca
  where ca.course_id = lpc.course_id and ca.user_id = lpa.user_id
)
group by lp.title, lpa.user_id
order by lp.title, missing_courses desc;
-- 3. Duplicate assignment rows. Expected: no rows.
select course_id, user_id, count(*) from public.course_assignments
group by course_id, user_id having count(*) > 1;

-- 4. Path assignments whose learner has no profiles row (skipped by 016). Review or delete by hand.
select lpa.path_id, lpa.user_id from public.learning_path_assignments lpa
where not exists (select 1 from public.profiles pr where pr.id = lpa.user_id);
