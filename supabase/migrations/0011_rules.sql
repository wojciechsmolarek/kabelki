-- Versioned inspection rules. Organization-scoped (project_id null) or
-- project-scoped; every save is a new immutable version, the current one is
-- always max(version) per (organization_id, project_id).

create function private.valid_rule_overrides(input jsonb)
returns boolean
language plpgsql immutable
security definer
set search_path = ''
as $$
declare
  k text;
  v jsonb;
  numeric_keys constant text[] := array['lineCm','alongRoadCm','crossingCm','depthEvery','compactionEvery','tapeMin','tapeMax'];
  bool_keys constant text[] := array['markerIntervention','markerEnds','activeHouse','inactiveContext','geolocation'];
begin
  if jsonb_typeof(input) is distinct from 'object' then
    return false;
  end if;
  if (input ? 'tapeMin') <> (input ? 'tapeMax') then
    return false;
  end if;
  if (input ? 'tapeMin')
     and (input->>'tapeMin')::numeric > (input->>'tapeMax')::numeric then
    return false;
  end if;
  for k, v in select e.key as k, e.value as v from jsonb_each(input) e loop
    if k = any(numeric_keys) then
      if jsonb_typeof(v) is distinct from 'number'
         or (v#>>'{}')::numeric <> floor((v#>>'{}')::numeric)
         or (v#>>'{}')::numeric < 1
         or (v#>>'{}')::numeric > 1000 then
        return false;
      end if;
    elsif k = any(bool_keys) then
      if jsonb_typeof(v) is distinct from 'boolean' then
        return false;
      end if;
    else
      return false;
    end if;
  end loop;
  return true;
end;
$$;
revoke execute on function private.valid_rule_overrides(jsonb) from public;
grant execute on function private.valid_rule_overrides(jsonb) to authenticated;

create table public.rule_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  project_id uuid references public.projects(id),
  version integer not null check (version > 0),
  overrides jsonb not null check (private.valid_rule_overrides(overrides)),
  created_at timestamptz default now() not null,
  created_by uuid not null default auth.uid() references auth.users(id),
  unique nulls not distinct (organization_id, project_id, version)
);

-- Versions must be sequential per scope: the trigger computes the expected
-- next version before insert; the unique index closes the concurrent race.
create function private.rule_version_next() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  expected integer;
begin
  select coalesce(max(version), 0) + 1 into expected
    from public.rule_versions
    where organization_id = new.organization_id
      and project_id is not distinct from new.project_id;
  if new.version is distinct from expected then
    raise exception 'Oczekiwano wersji %, otrzymano %', expected, new.version;
  end if;
  return new;
end;
$$;
revoke execute on function private.rule_version_next() from public;
create trigger rule_version_next before insert on public.rule_versions
  for each row execute function private.rule_version_next();

alter table public.rule_versions enable row level security;
revoke all on public.rule_versions from anon, authenticated;
grant select on public.rule_versions to authenticated;
grant insert (organization_id, project_id, version, overrides)
  on public.rule_versions to authenticated;

create policy rule_versions_select on public.rule_versions
  for select to authenticated
  using (
    private.is_member(organization_id)
    and (project_id is null or private.can_access_project(project_id))
  );
create policy rule_versions_insert on public.rule_versions
  for insert to authenticated
  with check (
    private.is_org_admin(organization_id)
    and (
      project_id is null
      or exists (
        select 1 from public.projects p
        where p.id = rule_versions.project_id
          and p.organization_id = rule_versions.organization_id
      )
    )
  );

create view public.current_rule_versions with (security_invoker = true) as
  select distinct on (organization_id, project_id) *
  from public.rule_versions
  order by organization_id, project_id, version desc;
revoke all on public.current_rule_versions from anon, authenticated;
grant select on public.current_rule_versions to authenticated;
