-- One consistent project read. Geometry remains admin-only; reviewers receive
-- inspection points and candidate photo IDs, never the full layer attributes.
create function public.documentation_input(target uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, extensions, pg_temp
as $$
begin
  if not exists (select 1 from public.areas a where a.project_id=target
                 and private.can_review_area(a.id)) then
    raise insufficient_privilege;
  end if;
  return (
    with features as materialized (
      select layer, fid, geom, attrs from public.current_deepup_features
      where project_id=target and layer in ('trass','duct','duct_connector','address_point','marker')
    ), objects as (
      select layer, fid, geom,
        case when layer='address_point' then concat_ws(' ',attrs->>'address_street',
          concat(attrs->>'address_house_number',attrs->>'address_addition')) end as label
      from features where layer<>'duct'
      union all
      select 'start',fid,st_startpoint(geom),null from features where layer='duct'
      union all
      select 'end',fid,st_endpoint(geom),null from features where layer='duct'
    ), points as (
      select *, case when layer='trass' then st_lineinterpolatepoint(geom,0.5) else geom end as anchor
      from objects
    ), located as materialized (
      select *, (case when st_y(anchor)<0 then 32700 else 32600 end
                  + least(60,1+floor((st_x(anchor)+180)/6)::int)) as srid from points
    ), projected as materialized (
      select *,st_transform(geom,srid) as xy from located
    ), project_photos as (
      select p.id,p.category,p.geom,p.source_modified_at from public.photos p
      join public.areas a on a.id=p.area_id where a.project_id=target and p.source='deepup'
    )
    select jsonb_build_object(
      'sync',(select jsonb_build_object('status',status,'count',stats->'photos','at',finished_at)
              from public.sync_runs where project_id=target and source='deepup' order by started_at desc limit 1),
      'layers',(select jsonb_object_agg(layer,feature_count) from public.deepup_layers where project_id=target),
      'photos',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'category',p.category,
          'gps',p.geom is not null,'observations',s.observations,'version',s.analysis_version,
          'current',s.source_hash is not null and p.source_modified_at is not null
            and s.source_modified_at=p.source_modified_at))
        from project_photos p left join public.photo_suggestions s on s.photo_id=p.id),'[]'),
      'objects',coalesce((select jsonb_agg(jsonb_build_object('layer',o.layer,'fid',o.fid,
        'label',o.label,'lon',st_x(o.anchor),'lat',st_y(o.anchor),
        'metres',case when o.layer='trass' then st_length(o.geom::geography) end,
        'near',coalesce((
          -- 5 m is a search corridor only, not an acceptance tolerance.
          select jsonb_agg(jsonb_build_array(p.id,case when o.layer='trass' then
              st_linelocatepoint(o.xy,st_transform(p.geom,o.srid)) else 0 end))
          from public.photos p join public.areas a on a.id=p.area_id
          where a.project_id=target and p.source='deepup'
            and p.geom && st_expand(o.geom,0.00005/greatest(0.01,cos(radians(st_y(o.anchor)))))
            and st_dwithin(st_transform(p.geom,o.srid),o.xy,5)
        ),'[]'))) from projected o),'[]')
    )
  );
end;
$$;
revoke execute on function public.documentation_input(uuid) from public,anon;
grant execute on function public.documentation_input(uuid) to authenticated;
