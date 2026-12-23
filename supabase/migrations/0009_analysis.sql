alter table public.photo_suggestions
  add column analysis_version integer,
  add column observations jsonb check (jsonb_typeof(observations) = 'object'),
  add column source_modified_at timestamptz,
  add column source_hash text check (source_hash ~ '^[0-9a-f]{64}$');
create table public.photo_suggestion_history (
  id bigint generated always as identity primary key,
  photo_id uuid not null references public.photos(id),
  snapshot jsonb not null
);
alter table public.photo_suggestion_history enable row level security;
revoke all on public.photo_suggestion_history from anon, authenticated;
grant select on public.photo_suggestion_history to authenticated;
create policy suggestion_history_select on public.photo_suggestion_history for select to authenticated using (private.can_review_photo(photo_id));
create function private.archive_suggestion() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.analyzed_at is distinct from new.analyzed_at or old.body is distinct from new.body or old.observations is distinct from new.observations then
    insert into public.photo_suggestion_history(photo_id, snapshot) values(old.photo_id, to_jsonb(old));
  end if;
  return new;
end;
$$;
revoke execute on function private.archive_suggestion() from public;
create trigger archive_suggestion after update on public.photo_suggestions for each row execute function private.archive_suggestion();
