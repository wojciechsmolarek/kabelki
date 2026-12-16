-- 0006_reviewer_profiles: expose reviewer identities to members of the same
-- organizations so reports can show who checked a photo and when. Emails stay
-- inside the caller's organizations — no cross-org exposure.

create or replace function public.org_member_profiles()
returns table (user_id uuid, email text)
language sql stable security definer
set search_path = ''
as $$
  select distinct u.id, u.email::text
  from auth.users u
  join public.memberships m on m.user_id = u.id
  where m.organization_id in (
    select organization_id
    from public.memberships
    where user_id = auth.uid()
  );
$$;

revoke execute on function public.org_member_profiles() from public;
revoke execute on function public.org_member_profiles() from anon;
grant execute on function public.org_member_profiles() to authenticated;
