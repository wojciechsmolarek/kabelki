-- Reuse the reviewer gate and the same statement snapshot as the checklist.
-- Only expose display geometry; never return DeepUp object attributes.
create function public.documentation_map(target uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, extensions, pg_temp
as $$
declare
  inspection jsonb;
begin
  inspection := public.documentation_input(target);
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
      'inspection',inspection,
      'drawing',coalesce((select jsonb_object_agg(layer,paths) from drawing),'{}'),
      'locations',coalesce((select jsonb_object_agg(p.id,jsonb_build_array(
        a.id,st_y(p.geom),st_x(p.geom))) from public.photos p
        join public.areas a on a.id=p.area_id
        where a.project_id=target and p.source='deepup'),'{}')
    )
  );
end;
$$;
revoke execute on function public.documentation_map(uuid) from public,anon;
grant execute on function public.documentation_map(uuid) to authenticated;
