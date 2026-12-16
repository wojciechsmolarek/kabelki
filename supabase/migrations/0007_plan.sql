-- 0007_plan: link a QFieldCloud project and store the plan (Adressen layer)
-- imported from its GeoPackage. Plan rows carry the expected microduct color
-- and bundle per address; photo matching fills photos.expected_color.

alter table public.project_links add column qfield_project_id text;

create table public.plan_addresses (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id),
  external_id text not null,
  address text not null,
  color_subduct text,
  bundle text,
  geom extensions.geometry(Point, 4326),
  unique (project_id, external_id)
);
create index plan_addresses_project_idx on public.plan_addresses (project_id);

alter table public.plan_addresses enable row level security;

create policy plan_addresses_select on public.plan_addresses
  for select to authenticated
  using (private.can_access_project(project_id));

create policy plan_addresses_admin_insert on public.plan_addresses
  for insert to authenticated
  with check (private.is_project_admin(project_id));

create policy plan_addresses_admin_update on public.plan_addresses
  for update to authenticated
  using (private.is_project_admin(project_id))
  with check (private.is_project_admin(project_id));

create policy plan_addresses_admin_delete on public.plan_addresses
  for delete to authenticated
  using (private.is_project_admin(project_id));

grant select, insert, update, delete on public.plan_addresses to authenticated;
