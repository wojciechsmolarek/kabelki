-- 0002_vision: org-wide vision model selection by admins and stored AI
-- suggestions per photo. Run after 0001_foundation.sql.

create table public.vision_settings (
  organization_id uuid primary key references public.organizations(id),
  model_id text not null check (length(model_id) between 3 and 180),
  free_only boolean not null default true
);

create table public.photo_suggestions (
  photo_id uuid primary key references public.photos(id),
  model text not null,
  body text not null check (length(body) between 1 and 3000),
  analyzed_at timestamptz not null default now()
);

-- Is the current user an admin of exactly this organization?
create or replace function private.is_org_admin(target uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.user_id = auth.uid()
      and m.organization_id = target
      and m.role = 'admin'
  );
$$;

alter table public.vision_settings enable row level security;
alter table public.photo_suggestions enable row level security;

-- Members may read the settings of their organization: admins always, others
-- when they can access at least one project of the same org.
create policy vision_settings_select on public.vision_settings
  for select to authenticated
  using (
    private.is_org_admin(organization_id)
    or exists (
      select 1
      from public.projects p
      where p.organization_id = vision_settings.organization_id
        and private.can_access_project(p.id))
  );

create policy vision_settings_insert on public.vision_settings
  for insert to authenticated
  with check (private.is_org_admin(organization_id));

create policy vision_settings_update on public.vision_settings
  for update to authenticated
  using (private.is_org_admin(organization_id))
  with check (private.is_org_admin(organization_id));

create policy photo_suggestions_select on public.photo_suggestions
  for select to authenticated
  using (private.can_review_photo(photo_id));

create policy photo_suggestions_insert on public.photo_suggestions
  for insert to authenticated
  with check (private.can_review_photo(photo_id));

create policy photo_suggestions_update on public.photo_suggestions
  for update to authenticated
  using (private.can_review_photo(photo_id))
  with check (private.can_review_photo(photo_id));

-- Table-level grants; row access stays governed by RLS.
revoke all on public.vision_settings from anon;
revoke all on public.photo_suggestions from anon;
revoke all on public.vision_settings from authenticated;
revoke all on public.photo_suggestions from authenticated;
grant select, insert, update on public.vision_settings to authenticated;
grant select, insert, update on public.photo_suggestions to authenticated;

revoke execute on function private.is_org_admin(uuid) from public;
grant execute on function private.is_org_admin(uuid) to authenticated;

-- Organizations the caller administers; used for the admin flag in loadAreas.
create or replace view public.admin_organizations
with (security_invoker = true) as
select distinct organization_id
from public.projects
where private.is_org_admin(organization_id);

grant select on public.admin_organizations to authenticated;
