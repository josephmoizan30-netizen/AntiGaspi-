-- TEST-only offer photography. One private JPEG object per existing offer.
-- No changes to payments, orders, or existing offer data.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('offer-photos-test','offer-photos-test',false,262144,array['image/jpeg']);
alter table public.offers add constraint offers_test_photo_path
check (image_url is null or image_url = id::text || '/photo.jpg');
-- Owner access for editing and deleting even on an inactive or expired offer.
create policy offer_test_photo_owner_read on storage.objects for select to authenticated
using (bucket_id='offer-photos-test' and exists (
  select 1 from public.offers o join public.businesses b on b.id=o.business_id
  join public.profiles p on p.id=b.owner_id
  where storage.objects.name=o.id::text||'/photo.jpg' and b.owner_id=(select auth.uid()) and p.role='merchant'));
-- A photo is readable only if its offer is visible, still available, and references it.
create policy offer_test_photo_catalog_read on storage.objects for select to anon,authenticated
using (bucket_id='offer-photos-test' and exists (
  select 1 from public.offers o join public.businesses b on b.id=o.business_id
  where storage.objects.name=o.id::text||'/photo.jpg' and o.image_url=storage.objects.name
  and o.is_active and o.quantity>0 and o.pickup_end>now() and b.is_active));
create policy offer_test_photo_insert on storage.objects for insert to authenticated
with check (bucket_id='offer-photos-test' and exists (
  select 1 from public.offers o join public.businesses b on b.id=o.business_id
  join public.profiles p on p.id=b.owner_id
  where storage.objects.name=o.id::text||'/photo.jpg' and b.owner_id=(select auth.uid()) and p.role='merchant' and b.is_active));
create policy offer_test_photo_update on storage.objects for update to authenticated
using (bucket_id='offer-photos-test' and exists (
  select 1 from public.offers o join public.businesses b on b.id=o.business_id
  join public.profiles p on p.id=b.owner_id
  where storage.objects.name=o.id::text||'/photo.jpg' and b.owner_id=(select auth.uid()) and p.role='merchant' and b.is_active))
with check (bucket_id='offer-photos-test' and exists (
  select 1 from public.offers o join public.businesses b on b.id=o.business_id
  join public.profiles p on p.id=b.owner_id
  where storage.objects.name=o.id::text||'/photo.jpg' and b.owner_id=(select auth.uid()) and p.role='merchant' and b.is_active));
create policy offer_test_photo_delete on storage.objects for delete to authenticated
using (bucket_id='offer-photos-test' and exists (
  select 1 from public.offers o join public.businesses b on b.id=o.business_id
  join public.profiles p on p.id=b.owner_id
  where storage.objects.name=o.id::text||'/photo.jpg' and b.owner_id=(select auth.uid()) and p.role='merchant'));
