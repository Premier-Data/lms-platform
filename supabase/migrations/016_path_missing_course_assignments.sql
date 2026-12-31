-- Learners assigned a path before courses were added to it are missing those courses
-- (run in the LMS project veswdkvgcwtzjkcpjaft). Nothing here is applied automatically. Safe to re-run.
--
-- Assigning a path copies its courses into course_assignments once. Courses added later got no
-- rows for learners already on the path, so the dashboard and course page never showed them.
-- The app now adds these rows when a path is saved and when a learner opens the dashboard or
-- My courses, so this migration is optional: it repairs everyone at once instead of on next login.
--
-- Learners with no profiles row (e.g. a deleted user) are skipped: course_assignments.user_id
-- references profiles.
-- Only inserts missing not_started rows. Existing rows (status, progress, attempts) and
-- learning_path_assignments are not changed or deleted. It sends no email or notification.
-- Run 016_verify.sql first to preview, then after to confirm.
begin;
insert into public.course_assignments (course_id, user_id, status)
select distinct lpc.course_id, lpa.user_id, 'not_started'::public.assignment_status
from public.learning_path_assignments lpa
join public.learning_path_courses lpc on lpc.path_id = lpa.path_id
join public.profiles pr on pr.id = lpa.user_id
where not exists (
  select 1 from public.course_assignments ca
  where ca.course_id = lpc.course_id and ca.user_id = lpa.user_id
);
commit;
