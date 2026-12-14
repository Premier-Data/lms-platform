-- Verification for 015 (duel stats in Other). Read-only. Run after 015.
-- 1. The four duel stats. Expected: 4 rows, all group_name = Other.
select s.code, s.group_name from public.accuracy_sport_stats s
join public.accuracy_sports sp on sp.id = s.sport_id
where sp.key = 'soccer' and lower(s.code) in ('aerialwin', 'aerialloss', 'groundduelwin', 'groundduelloss')
order by s.code;
-- 2. Duel stats still outside Other. Expected: 0.
select count(*) as duels_not_in_other from public.accuracy_sport_stats s
join public.accuracy_sports sp on sp.id = s.sport_id
where sp.key = 'soccer' and lower(s.code) in ('aerialwin', 'aerialloss', 'groundduelwin', 'groundduelloss')
  and s.group_name is distinct from 'Other';
