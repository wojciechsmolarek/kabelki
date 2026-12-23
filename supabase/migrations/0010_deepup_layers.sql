create table public.deepup_features (
 project_id uuid not null references public.projects(id),
 layer text not null check (layer in ('trass','trass_segmented','trench_segmented','trass_depth','trass_surface','trass_laying','marker','duct','duct_connector','address_point','network_node')),
 snapshot text not null check (snapshot ~ '^[0-9a-f]{64}$'),
 fid text not null check (length(fid) between 1 and 200),
 geom extensions.geometry(Geometry,4326),
 attrs jsonb not null,
 primary key(project_id,layer,snapshot,fid)
);
create index deepup_features_gix on public.deepup_features using gist (geom);
create table public.deepup_layers (
 project_id uuid not null references public.projects(id), layer text not null,
 snapshot text not null check (snapshot ~ '^[0-9a-f]{64}$'),
 feature_count integer not null check (feature_count>=0),
 missing_geom integer not null check (missing_geom between 0 and feature_count),
 synced_at timestamptz not null default now(), primary key(project_id,layer)
);
alter table public.deepup_features enable row level security;
alter table public.deepup_layers enable row level security;
revoke all on public.deepup_features, public.deepup_layers from anon, authenticated;
grant select, insert on public.deepup_features to authenticated;
grant select, insert, update on public.deepup_layers to authenticated;
create policy features_admin_read on public.deepup_features for select to authenticated using (private.is_project_admin(project_id));
create policy features_admin_insert on public.deepup_features for insert to authenticated with check (private.is_project_admin(project_id));
create policy layers_admin on public.deepup_layers for all to authenticated using (private.is_project_admin(project_id)) with check (private.is_project_admin(project_id));
create view public.current_deepup_features with (security_invoker = true) as
 select f.* from public.deepup_features f join public.deepup_layers l using (project_id,layer,snapshot);
revoke all on public.current_deepup_features from anon,authenticated;
grant select on public.current_deepup_features to authenticated;
