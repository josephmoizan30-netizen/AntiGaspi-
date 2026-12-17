-- Additive TEST migration: payments and orders are unaffected.
alter table public.businesses
 add column latitude double precision,
 add column longitude double precision,
 add constraint businesses_coordinates_valid check (
   (latitude is null and longitude is null) or
   (latitude is not null and longitude is not null and latitude between -90 and 90 and longitude between -180 and 180)
 );
-- Existing RLS controls public active rows and owner-only updates.
grant select (latitude,longitude) on public.businesses to anon, authenticated;
grant update (latitude,longitude) on public.businesses to authenticated;
