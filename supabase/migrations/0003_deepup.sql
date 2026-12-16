-- 0003_deepup: DeepUp source metadata on photos, admin write policies for
-- project linking and sync, helper for admin org discovery. Run after
-- 0002_vision.sql.

-- Photo provenance and geometry. object_path='deepup:<fid>' marks rows whose
-- binary lives in DeepUp; the route resolves it on demand through RLS.
alter table public.photos
  add column source text not null default 'storage',
  add column external_id text,
  add column device text,
  add column source_modified_at timestamptz,
  add column geom extensions.geometry(Point, 4326);

alter table public.sync_runs add column stats jsonb;

create index photos_geom_gix on public.photos using gist (geom);
create index photos_external_id_idx on public.photos (external_id);
create unique index areas_project_name_uidx on public.areas (project_id, name);

-- ---------------------------------------------------------------------------
-- Admin helpers (security definer, fixed search_path)
-- ---------------------------------------------------------------------------

-- Is the caller an admin of the organization that owns this project?
create or replace function private.is_project_admin(target uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.projects p
    where p.id = target
      and private.is_org_admin(p.organization_id)
  );
$$;

-- Is the caller an admin of the organization owning this area's project?
create or replace function private.is_area_admin(target uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.areas a
    where a.id = target
      and private.is_project_admin(a.project_id)
  );
$$;

-- Is the caller a member (any role) of this organization?
create or replace function private.is_member(target uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.user_id = auth.uid()
      and m.organization_id = target
  );
$$;

-- Organizations the caller administers — works before any project exists,
-- unlike the project-scoped admin_organizations view.
create or replace function public.my_admin_orgs()
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select organization_id
  from public.memberships
  where user_id = auth.uid() and role = 'admin';
$$;

-- ---------------------------------------------------------------------------
-- Write access for org admins (linking projects, running sync).
-- Reads keep existing policies; these only add insert/update.
-- ---------------------------------------------------------------------------

create policy projects_admin_insert on public.projects
  for insert to authenticated
  with check (private.is_org_admin(organization_id));

create policy projects_admin_update on public.projects
  for update to authenticated
  using (private.is_org_admin(organization_id))
  with check (private.is_org_admin(organization_id));

create policy areas_admin_insert on public.areas
  for insert to authenticated
  with check (private.is_project_admin(project_id));

create policy areas_admin_update on public.areas
  for update to authenticated
  using (private.is_project_admin(project_id))
  with check (private.is_project_admin(project_id));

create policy photos_admin_insert on public.photos
  for insert to authenticated
  with check (private.is_area_admin(area_id));

create policy photos_admin_update on public.photos
  for update to authenticated
  using (private.is_area_admin(id))
  with check (private.is_area_admin(id));

create policy project_links_select on public.project_links
  for select to authenticated
  using (private.can_access_project(project_id));

create policy project_links_admin_insert on public.project_links
  for insert to authenticated
  with check (private.is_project_admin(project_id));

create policy project_links_admin_update on public.project_links
  for update to authenticated
  using (private.is_project_admin(project_id))
  with check (private.is_project_admin(project_id));

create policy sync_runs_select on public.sync_runs
  for select to authenticated
  using (private.can_access_project(project_id));

create policy sync_runs_admin_insert on public.sync_runs
  for insert to authenticated
  with check (private.is_project_admin(project_id));

create policy sync_runs_admin_update on public.sync_runs
  for update to authenticated
  using (private.is_project_admin(project_id))
  with check (private.is_project_admin(project_id));

create policy organizations_member_select on public.organizations
  for select to authenticated
  using (private.is_member(id));

-- Table-level grants; row access stays governed by RLS.
grant select on public.organizations to authenticated;
grant insert, update on public.projects to authenticated;
grant insert, update on public.areas to authenticated;
grant insert, update on public.photos to authenticated;
grant select, insert, update on public.project_links to authenticated;
grant select, insert, update on public.sync_runs to authenticated;

revoke execute on function private.is_project_admin(uuid) from public;
revoke execute on function private.is_area_admin(uuid) from public;
revoke execute on function private.is_member(uuid) from public;
grant execute on function private.is_project_admin(uuid) to authenticated;
grant execute on function private.is_area_admin(uuid) to authenticated;
grant execute on function private.is_member(uuid) to authenticated;
revoke execute on function public.my_admin_orgs() from public;
revoke execute on function public.my_admin_orgs() from anon;
grant execute on function public.my_admin_orgs() to authenticated;
