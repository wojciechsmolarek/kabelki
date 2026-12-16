-- 0001_foundation.sql — foundation schema, permissions (RLS) and storage buckets.
-- Apply manually in the Supabase SQL editor of the target (non-production) project.
-- See supabase/README.md for provisioning notes.

create extension if not exists postgis with schema extensions;

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null
);

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  name text not null,
  unique (organization_id, id)
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  name text not null
);

create table public.areas (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id),
  name text not null,
  boundary extensions.geometry(MultiPolygon, 4326)
);

create table public.memberships (
  user_id uuid not null references auth.users (id),
  organization_id uuid not null references public.organizations (id),
  role text not null check (role in ('admin', 'controller', 'group')),
  group_id uuid,
  primary key (user_id, organization_id),
  foreign key (organization_id, group_id) references public.groups (organization_id, id),
  check ((role = 'group') = (group_id is not null))
);

create table public.controller_projects (
  user_id uuid not null references auth.users (id),
  project_id uuid not null references public.projects (id),
  primary key (user_id, project_id)
);

create table public.group_assignments (
  group_id uuid not null references public.groups (id),
  area_id uuid not null references public.areas (id),
  primary key (group_id, area_id)
);

create table public.device_assignments (
  group_id uuid not null references public.groups (id),
  project_id uuid not null references public.projects (id),
  device text not null,
  valid_from date,
  valid_to date,
  check (valid_from is null or valid_to is null or valid_to >= valid_from)
);

create table public.project_links (
  project_id uuid primary key references public.projects (id),
  deepup_id uuid,
  qfield_id uuid,
  layer_mapping jsonb
);

create table public.sync_runs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id),
  source text,
  status text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create table public.rulesets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects (id),
  name text not null,
  version integer not null default 1
);

create table public.rules (
  id uuid primary key default gen_random_uuid(),
  ruleset_id uuid not null references public.rulesets (id),
  code text not null,
  source text,
  scope jsonb,
  method text,
  weight numeric
);

create table public.photos (
  id uuid primary key default gen_random_uuid(),
  area_id uuid not null references public.areas (id),
  address text,
  category text,
  captured_at timestamptz,
  object_path text not null unique,
  expected_color text,
  observed_color text,
  depth_cm numeric,
  crossing boolean
);

create table public.reviews (
  photo_id uuid primary key references public.photos (id),
  reviewer_id uuid not null default auth.uid() references auth.users (id),
  decision text not null check (decision in ('ok', 'missing', 'fix', 'clarify')),
  note text check (note is null or length(note) <= 2000),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index groups_organization_id_idx on public.groups (organization_id);
create index projects_organization_id_idx on public.projects (organization_id);
create index areas_project_id_idx on public.areas (project_id);
create index areas_boundary_gix on public.areas using gist (boundary);
create index memberships_organization_id_idx on public.memberships (organization_id);
create index memberships_group_id_idx on public.memberships (group_id);
create index controller_projects_project_id_idx on public.controller_projects (project_id);
create index group_assignments_area_id_idx on public.group_assignments (area_id);
create index device_assignments_group_id_idx on public.device_assignments (group_id);
create index device_assignments_project_id_idx on public.device_assignments (project_id);
create index sync_runs_project_id_idx on public.sync_runs (project_id);
create index rulesets_project_id_idx on public.rulesets (project_id);
create index rules_ruleset_id_idx on public.rules (ruleset_id);
create index photos_area_id_idx on public.photos (area_id);
create index reviews_reviewer_id_idx on public.reviews (reviewer_id);

-- ---------------------------------------------------------------------------
-- Permission helpers (private, security definer, fixed search_path).
-- They read memberships on behalf of the caller; memberships itself stays
-- fully denied to clients.
-- ---------------------------------------------------------------------------

create or replace function private.can_access_project(target uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.projects p
    join public.memberships m
      on m.organization_id = p.organization_id
     and m.user_id = auth.uid()
    where p.id = target
      and (
        m.role = 'admin'
        or (m.role = 'controller' and exists (
          select 1
          from public.controller_projects cp
          where cp.user_id = m.user_id
            and cp.project_id = p.id))
        or (m.role = 'group' and exists (
          select 1
          from public.group_assignments ga
          join public.areas a on a.id = ga.area_id
          where ga.group_id = m.group_id
            and a.project_id = p.id))
      )
  );
$$;

create or replace function private.can_access_area(target uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.areas a
    join public.projects p on p.id = a.project_id
    join public.memberships m
      on m.organization_id = p.organization_id
     and m.user_id = auth.uid()
    where a.id = target
      and (
        m.role = 'admin'
        or (m.role = 'controller' and exists (
          select 1
          from public.controller_projects cp
          where cp.user_id = m.user_id
            and cp.project_id = p.id))
        or (m.role = 'group' and exists (
          select 1
          from public.group_assignments ga
          where ga.group_id = m.group_id
            and ga.area_id = a.id))
      )
  );
$$;

create or replace function private.can_access_photo(target uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.photos ph
    where ph.id = target
      and private.can_access_area(ph.area_id)
  );
$$;

-- Write-side check: identical access rules minus the 'group' role.
create or replace function private.can_review_area(target uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.areas a
    join public.projects p on p.id = a.project_id
    join public.memberships m
      on m.organization_id = p.organization_id
     and m.user_id = auth.uid()
    where a.id = target
      and (
        m.role = 'admin'
        or (m.role = 'controller' and exists (
          select 1
          from public.controller_projects cp
          where cp.user_id = m.user_id
            and cp.project_id = p.id))
      )
  );
$$;

create or replace function private.can_review_photo(target uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.photos ph
    where ph.id = target
      and private.can_review_area(ph.area_id)
  );
$$;

-- Exposed to clients: may the current user review photos in this area?
create or replace function public.can_review_area(target uuid)
returns boolean
language sql stable security invoker
set search_path = ''
as $$
  select private.can_review_area(target);
$$;

-- Keep reviews immutable-anchored and fresh.
create or replace function private.reviews_before_update()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.photo_id is distinct from old.photo_id then
    raise exception 'reviews.photo_id is immutable';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger reviews_before_update
  before update on public.reviews
  for each row execute function private.reviews_before_update();

-- ---------------------------------------------------------------------------
-- Row level security: deny by default everywhere, then open only the reads
-- and review writes described above.
-- ---------------------------------------------------------------------------

alter table public.organizations enable row level security;
alter table public.groups enable row level security;
alter table public.projects enable row level security;
alter table public.areas enable row level security;
alter table public.memberships enable row level security;
alter table public.controller_projects enable row level security;
alter table public.group_assignments enable row level security;
alter table public.device_assignments enable row level security;
alter table public.project_links enable row level security;
alter table public.sync_runs enable row level security;
alter table public.rulesets enable row level security;
alter table public.rules enable row level security;
alter table public.photos enable row level security;
alter table public.reviews enable row level security;

create policy projects_select on public.projects
  for select to authenticated
  using (private.can_access_project(id));

create policy areas_select on public.areas
  for select to authenticated
  using (private.can_access_area(id));

create policy photos_select on public.photos
  for select to authenticated
  using (private.can_access_photo(id));

create policy reviews_select on public.reviews
  for select to authenticated
  using (private.can_access_photo(photo_id));

create policy reviews_insert on public.reviews
  for insert to authenticated
  with check (reviewer_id = auth.uid() and private.can_review_photo(photo_id));

create policy reviews_update on public.reviews
  for update to authenticated
  using (private.can_review_photo(photo_id))
  with check (reviewer_id = auth.uid() and private.can_review_photo(photo_id));

-- Table-level grants; row access stays governed by RLS.
grant select on public.areas to authenticated;
grant select on public.projects to authenticated;
grant select on public.photos to authenticated;
grant select, insert, update on public.reviews to authenticated;

-- Function privileges. Policy expressions are evaluated as the query invoker,
-- so `authenticated` must be able to EXECUTE the permission helpers even
-- though the private schema is not exposed over the API.
revoke execute on function private.can_access_project(uuid) from public;
revoke execute on function private.can_access_area(uuid) from public;
revoke execute on function private.can_access_photo(uuid) from public;
revoke execute on function private.can_review_area(uuid) from public;
revoke execute on function private.can_review_photo(uuid) from public;
revoke execute on function private.reviews_before_update() from public;
grant usage on schema private to authenticated;
grant execute on function private.can_access_project(uuid) to authenticated;
grant execute on function private.can_access_area(uuid) to authenticated;
grant execute on function private.can_access_photo(uuid) to authenticated;
grant execute on function private.can_review_area(uuid) to authenticated;
grant execute on function private.can_review_photo(uuid) to authenticated;
revoke execute on function public.can_review_area(uuid) from public;
revoke execute on function public.can_review_area(uuid) from anon;
grant execute on function public.can_review_area(uuid) to authenticated;

-- Which areas may the caller review? security_invoker keeps area RLS in force
-- and lets the app join the id set in one paginated read.
create or replace view public.reviewable_areas
with (security_invoker = true) as
select id from public.areas where private.can_review_area(id);

grant select on public.reviewable_areas to authenticated;

-- ---------------------------------------------------------------------------
-- Storage: private buckets; photos readable only when the object name matches
-- the object_path of a photo the caller may access.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values
  ('photos', 'photos', false),
  ('thumbs', 'thumbs', false),
  ('plan-files', 'plan-files', false)
on conflict (id) do nothing;

create policy photos_objects_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'photos'
    and exists (
      select 1
      from public.photos ph
      where ph.object_path = storage.objects.name
        and private.can_access_photo(ph.id))
  );
