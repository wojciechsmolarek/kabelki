create view public.area_progress with (security_invoker=true) as
select a.id as area_id,count(p.id)::integer as total,count(r.photo_id)::integer as reviewed
from public.areas a left join public.photos p on p.area_id=a.id
left join public.reviews r on r.photo_id=p.id group by a.id;
revoke all on public.area_progress from public,anon,authenticated;
grant select on public.area_progress to authenticated;
