-- Soccer duel stats move to the Other group (run in the LMS project veswdkvgcwtzjkcpjaft).
-- Nothing here is applied automatically. Safe to re-run.
--
-- 008 seeds accuracy_sport_stats only for missing codes, so databases that already ran 008 still
-- hold these four rows under General Play. This moves them to Other, matching lib/accuracy/stat-catalog.ts.
-- Only group_name changes; stat codes, names and saved templates are not touched.
begin;
update public.accuracy_sport_stats s
set group_name = 'Other'
from public.accuracy_sports sp
where s.sport_id = sp.id
  and sp.key = 'soccer'
  and lower(s.code) in ('aerialwin', 'aerialloss', 'groundduelwin', 'groundduelloss')
  and s.group_name is distinct from 'Other';
commit;
