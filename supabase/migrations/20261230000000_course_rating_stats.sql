-- Average rating and number of ratings per published course, for the course rating widget.
-- Counts whole-course ratings only (module_id is null). Courses with no ratings are listed
-- with rating_count = 0 and average_rating = null.
--
-- security_invoker: the view reads courses and ratings with the caller's privileges,
-- so the existing RLS policies (published courses, public ratings) still apply.

create view public.course_rating_stats
with (security_invoker = true)
as
select
  c.id                       as course_id,
  c.slug,
  count(r.id)::integer       as rating_count,
  round(avg(r.rating), 1)    as average_rating
from public.courses c
left join public.ratings r
  on r.course_id = c.id
 and r.module_id is null
where c.is_published
group by c.id, c.slug;

revoke all on public.course_rating_stats from anon, authenticated;
grant select on public.course_rating_stats to anon, authenticated;
