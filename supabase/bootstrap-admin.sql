-- Tylko pierwszy administrator nowej instalacji. W SQL Editorze zastąp placeholder UID użytkownika z Authentication > Users.
do $$
declare
  admin_uid uuid := 'WSTAW_UID_Z_AUTH';
  org_id uuid;
begin
  if not exists (select 1 from auth.users where id = admin_uid) then
    raise exception 'Nie znaleziono konta w Supabase Auth';
  end if;
  lock table public.organizations in share row exclusive mode;
  if exists (select 1 from public.organizations) then
    if exists (select 1 from public.memberships m join public.organizations o on o.id = m.organization_id where o.name = 'Instatel' and m.user_id = admin_uid and m.role = 'admin') then
      return;
    end if;
    raise exception 'Organizacja już istnieje. Ten skrypt służy tylko do pierwszego uruchomienia.';
  end if;
  insert into public.organizations(name) values ('Instatel') returning id into org_id;
  insert into public.memberships(user_id, organization_id, role) values (admin_uid, org_id, 'admin');
end;
$$;
