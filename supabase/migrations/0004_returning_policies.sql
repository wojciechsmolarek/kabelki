-- 0004_returning_policies: fix INSERT ... RETURNING on projects/areas/photos.
--
-- For RETURNING, PostgreSQL also applies the SELECT policy's USING to the
-- pending row. The old policies called helpers that look the row's own id up
-- in the same table — invisible to the check's snapshot — so every
-- insert().select() failed with 42501. The replacements receive the parent
-- foreign keys straight from the row instead; parent rows are committed by
-- the time the child is inserted.

-- Project row: needs (id, organization_id).
create or replace function private.can_access_project_row(proj uuid, org uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_org_admin(org)
    or exists (
      select 1
      from public.memberships m
      where m.user_id = auth.uid()
        and m.organization_id = org
        and (
          (m.role = 'controller' and exists (
            select 1
            from public.controller_projects cp
            where cp.user_id = m.user_id
              and cp.project_id = proj))
          or (m.role = 'group' and exists (
            select 1
            from public.group_assignments ga
            join public.areas a on a.id = ga.area_id
            where ga.group_id = m.group_id
              and a.project_id = proj))
        )
    );
$$;

-- Area row: needs (id, project_id); the project row is already committed.
create or replace function private.can_access_area_row(a uuid, proj uuid)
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
    where p.id = proj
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
            and ga.area_id = a))
      )
  );
$$;

-- Photo row: the referenced area exists before the photo is inserted, so the
-- existing id-based helper is safe to reuse with the row's area_id.
create or replace function private.can_access_photo_row(ph uuid, a uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.can_access_area(a);
$$;

drop policy projects_select on public.projects;
create policy projects_select on public.projects
  for select to authenticated
  using (private.can_access_project_row(id, organization_id));

drop policy areas_select on public.areas;
create policy areas_select on public.areas
  for select to authenticated
  using (private.can_access_area_row(id, project_id));

drop policy photos_select on public.photos;
create policy photos_select on public.photos
  for select to authenticated
  using (private.can_access_photo_row(id, area_id));

revoke execute on function private.can_access_project_row(uuid, uuid) from public;
revoke execute on function private.can_access_area_row(uuid, uuid) from public;
revoke execute on function private.can_access_photo_row(uuid, uuid) from public;
grant execute on function private.can_access_project_row(uuid, uuid) to authenticated;
grant execute on function private.can_access_area_row(uuid, uuid) to authenticated;
grant execute on function private.can_access_photo_row(uuid, uuid) to authenticated;
