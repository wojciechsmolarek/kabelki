-- Check visibility once per area, not once per photo and decision.
create function private.visible_area_progress() returns table(area_id uuid,total integer,reviewed integer)
language sql stable security definer set search_path = '' as $$
  with visible as materialized (
    select id from public.areas where private.can_access_area(id)
  )
  select a.id,count(p.id)::integer,count(r.photo_id)::integer
  from visible a left join public.photos p on p.area_id=a.id
  left join public.reviews r on r.photo_id=p.id group by a.id;
$$;
revoke all on function private.visible_area_progress() from public,anon;
grant execute on function private.visible_area_progress() to authenticated;
create or replace view public.area_progress with (security_invoker=true) as
select * from private.visible_area_progress();

-- Separate PostgREST statement budgets. Compare source revisions before joining.
create function public.documentation_map_part(target uuid, part text) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, extensions, pg_temp
as $$
declare
  revision jsonb;
begin
  if not exists (select 1 from public.areas a where a.project_id=target and private.can_review_area(a.id)) then
    raise insufficient_privilege;
  end if;
  revision := jsonb_build_array(
    (select jsonb_object_agg(layer,snapshot) from public.deepup_layers where project_id=target),
    (select jsonb_build_array(id,status,finished_at) from public.sync_runs where project_id=target and source='deepup' order by started_at desc,id desc limit 1)
  );
  if part='inspection' then
    return jsonb_build_object('revision',revision::text,'inspection',public.documentation_input(target));
  elsif part is distinct from 'drawing' then
    raise invalid_parameter_value;
  end if;
  return (
    with lines as (
      select layer, fid, geom, st_lineinterpolatepoint(geom,0.5) as anchor
      from public.current_deepup_features
      where project_id=target and layer in ('trass','trench_segmented','duct')
        and geom is not null
    ), projected as (
      select layer, fid, st_transform(geom,
        (case when st_y(anchor)<0 then 32700 else 32600 end
          + least(60,1+floor((st_x(anchor)+180)/6)::int))) as xy
      from lines
    ), drawing as (
      select layer, jsonb_object_agg(fid,
        st_asgeojson(st_transform(st_simplify(xy,0.2,true),4326),7)::jsonb->'coordinates'
      ) as paths from projected group by layer
    )
    select jsonb_build_object(
      'revision',revision::text,
      'drawing',coalesce((select jsonb_object_agg(layer,paths) from drawing),'{}'),
      'locations',coalesce((select jsonb_object_agg(p.id,jsonb_build_array(
        a.id,st_y(p.geom),st_x(p.geom))) from public.photos p
        join public.areas a on a.id=p.area_id
        where a.project_id=target and p.source='deepup'),'{}')
    )
  );
end;
$$;
revoke all on function public.documentation_map_part(uuid,text) from public,anon;
grant execute on function public.documentation_map_part(uuid,text) to authenticated;
