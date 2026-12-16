-- 0005_photo_update_policy: photos_admin_update passed the photo's own id to
-- is_area_admin(), which expects an area id — so it was always false. Upserts
-- (INSERT ... ON CONFLICT DO UPDATE) apply the update policy's WITH CHECK to
-- proposed rows even when nothing conflicts, which broke photo sync entirely.

drop policy photos_admin_update on public.photos;
create policy photos_admin_update on public.photos
  for update to authenticated
  using (private.is_area_admin(area_id))
  with check (private.is_area_admin(area_id));
