-- TEST only: no data changes. Guard publication and reactivation at the API layer.
-- Existing offers remain readable by their owners and customers with orders;
-- privileged stock restoration, expiry and payment processing are unaffected by these RLS checks.
do $$
begin
 if exists(select 1 from antigaspi_admin_private.ledger where mode is distinct from 'TEST') then
   raise exception 'TEST-only migration';
 end if;
 if exists(select 1 from public.businesses b where b.is_active and not exists(
  select 1 from public.business_verifications_test d where d.business_id=b.id and d.status='approved'
  and row(d.business_name,d.business_address,d.business_city) is not distinct from row(b.name,b.address,b.city))) then
   raise exception 'Resolve legacy unverified active businesses individually before deploying';
 end if;
end $$;
create policy offers_verified_insert_test on public.offers as restrictive for insert to authenticated
with check (exists (
 select 1 from public.businesses b join public.business_verifications_test d on d.business_id=b.id
 where b.id=offers.business_id and b.owner_id=auth.uid() and b.is_active=true and d.status='approved'
 and row(d.business_name,d.business_address,d.business_city) is not distinct from row(b.name,b.address,b.city)));
create policy offers_verified_update_test on public.offers as restrictive for update to authenticated
using (true)
with check (not coalesce(is_active,false) or exists (
 select 1 from public.businesses b join public.business_verifications_test d on d.business_id=b.id
 where b.id=offers.business_id and b.owner_id=auth.uid() and b.is_active=true and d.status='approved'
 and row(d.business_name,d.business_address,d.business_city) is not distinct from row(b.name,b.address,b.city)));
