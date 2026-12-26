-- TEST only. Confidential merchant onboarding, no historical payment changes.
create schema antigaspi_verification_private;
revoke all on schema antigaspi_verification_private from public,anon,authenticated;
grant usage on schema antigaspi_verification_private to authenticated;

create table public.business_verifications_test (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id),
 rut text not null check (rut ~ '^[0-9]{7,8}-[0-9K]$'),
 status text not null default 'draft' check(status in ('draft','pending','approved','rejected','abandoned')),
 business_name text, business_address text, business_city text,
 created_at timestamptz not null default now(),
 submitted_at timestamptz, reviewed_at timestamptz, reviewed_by uuid,
 review_note text check (length(review_note)<=500),
 check (status not in ('pending','approved','rejected') or submitted_at is not null),
 check (status not in ('approved','rejected') or (reviewed_at is not null and reviewed_by is not null))
);
create unique index business_verification_current_test on public.business_verifications_test(business_id)
where status in ('draft','pending','approved');
create index business_verification_history_test on public.business_verifications_test(business_id,created_at desc);
alter table public.business_verifications_test enable row level security;
revoke all on public.business_verifications_test from public,anon,authenticated;
grant select on public.business_verifications_test to authenticated;

create function antigaspi_verification_private.owns_business(p_business uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists (
 select 1 from public.businesses b join public.profiles p on p.id=b.owner_id
 where b.id=p_business and b.owner_id=auth.uid() and p.role='merchant')
$$;
revoke all on function antigaspi_verification_private.owns_business(uuid) from public,anon,authenticated;
grant execute on function antigaspi_verification_private.owns_business(uuid) to authenticated;
create policy verification_owner_read on public.business_verifications_test for select to authenticated
using (antigaspi_verification_private.owns_business(business_id));
create policy verification_admin_read on public.business_verifications_test for select to authenticated
using (status in ('pending','approved','rejected') and public.enterprise_admin_access());

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('business-verification-test','business-verification-test',false,2097152,array['application/pdf','image/jpeg','image/png']);
-- Object keys are dossier UUID + fixed slot; no original filename, public URL or overwrite.
create policy verification_test_read on storage.objects for select to authenticated using (
 bucket_id='business-verification-test' and exists (
 select 1 from public.business_verifications_test d where name in (d.id::text||'/sanitary',d.id::text||'/tax')
 and (antigaspi_verification_private.owns_business(d.business_id)
 or (d.status in ('pending','approved','rejected') and public.enterprise_admin_access()))
 ));
create policy verification_test_upload on storage.objects for insert to authenticated with check (
 bucket_id='business-verification-test' and exists (
 select 1 from public.business_verifications_test d where d.status='draft'
 and name in (d.id::text||'/sanitary',d.id::text||'/tax')
 and antigaspi_verification_private.owns_business(d.business_id)
 ));
-- No UPDATE/DELETE policy: prevent replacing reviewed evidence or races with review.

create function antigaspi_verification_private.start_dossier(p_business uuid,p_rut text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 if not antigaspi_verification_private.owns_business(p_business) then raise exception 'No autorizado' using errcode='42501'; end if;
 if p_rut is null or p_rut !~ '^[0-9]{7,8}-[0-9K]$' then raise exception 'RUT inválido'; end if;
 perform 1 from public.businesses where id=p_business for update;
 if (select count(*) from public.business_verifications_test where business_id=p_business)>=5 then raise exception 'Límite TEST de expedientes; contacta al administrador'; end if;
 insert into public.business_verifications_test(business_id,rut) values(p_business,p_rut) returning id into v_id;
 return v_id;
end $$;

create function antigaspi_verification_private.documents_complete(p_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select count(*)=2 from storage.objects where bucket_id='business-verification-test'
 and name in (p_id::text||'/sanitary',p_id::text||'/tax')
$$;
create function antigaspi_verification_private.submit_dossier(p_id uuid,p_abandon boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare d public.business_verifications_test%rowtype; b public.businesses%rowtype;
begin
 select * into d from public.business_verifications_test where id=p_id for update;
 if not found or d.status<>'draft' or not antigaspi_verification_private.owns_business(d.business_id) or p_abandon is null then raise exception 'No autorizado' using errcode='42501'; end if;
 if p_abandon then update public.business_verifications_test set status='abandoned' where id=p_id; return true; end if;
 if not antigaspi_verification_private.documents_complete(p_id) then raise exception 'Faltan documentos'; end if;
 select * into strict b from public.businesses where id=d.business_id;
 update public.business_verifications_test set status='pending',submitted_at=now(),business_name=b.name,business_address=b.address,business_city=b.city where id=p_id;
 return true;
end $$;

create function antigaspi_verification_private.review_dossier(p_id uuid,p_approve boolean,p_note text)
returns boolean language plpgsql security definer set search_path='' as $$
declare d public.business_verifications_test%rowtype; b public.businesses%rowtype;
begin
 if not antigaspi_admin_private.authorized() then raise exception 'No autorizado' using errcode='42501'; end if;
 if p_approve is null or length(coalesce(p_note,''))>500 or (not p_approve and length(btrim(coalesce(p_note,'')))=0) then raise exception 'Decisión inválida'; end if;
 select * into d from public.business_verifications_test where id=p_id for update;
 if not found or d.status<>'pending' then raise exception 'Expediente no pendiente'; end if;
 if p_approve then
  select * into strict b from public.businesses where id=d.business_id;
  if not antigaspi_verification_private.documents_complete(p_id) or row(d.business_name,d.business_address,d.business_city) is distinct from row(b.name,b.address,b.city) then raise exception 'Documentos o datos del comercio cambiaron'; end if;
 end if;
 update public.business_verifications_test set status=case when p_approve then 'approved' else 'rejected' end,reviewed_at=now(),reviewed_by=auth.uid(),review_note=nullif(btrim(coalesce(p_note,'')),'') where id=p_id;
 return true;
end $$;

create function public.start_business_verification_test(p_business uuid,p_rut text) returns uuid language sql security invoker set search_path='' as $$ select antigaspi_verification_private.start_dossier(p_business,p_rut) $$;
create function public.submit_business_verification_test(p_id uuid,p_abandon boolean default false) returns boolean language sql security invoker set search_path='' as $$ select antigaspi_verification_private.submit_dossier(p_id,p_abandon) $$;
create function public.review_business_verification_test(p_id uuid,p_approve boolean,p_note text default null) returns boolean language sql security invoker set search_path='' as $$ select antigaspi_verification_private.review_dossier(p_id,p_approve,p_note) $$;
revoke all on function antigaspi_verification_private.start_dossier(uuid,text),antigaspi_verification_private.documents_complete(uuid),antigaspi_verification_private.submit_dossier(uuid,boolean),antigaspi_verification_private.review_dossier(uuid,boolean,text),public.start_business_verification_test(uuid,text),public.submit_business_verification_test(uuid,boolean),public.review_business_verification_test(uuid,boolean,text) from public,anon,authenticated;
grant execute on function antigaspi_verification_private.start_dossier(uuid,text),antigaspi_verification_private.submit_dossier(uuid,boolean),antigaspi_verification_private.review_dossier(uuid,boolean,text),public.start_business_verification_test(uuid,text),public.submit_business_verification_test(uuid,boolean),public.review_business_verification_test(uuid,boolean,text) to authenticated;

-- Existing activated TEST businesses remain untouched. Any NEW activation must
-- have an approved dossier matching the current name/location. No payment changes.
create function antigaspi_verification_private.require_approved_dossier()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.is_active and (tg_op='INSERT' or not old.is_active or row(new.name,new.address,new.city) is distinct from row(old.name,old.address,old.city)) then
  if not exists(select 1 from public.business_verifications_test d where d.business_id=new.id and d.status='approved' and row(d.business_name,d.business_address,d.business_city) is not distinct from row(new.name,new.address,new.city)) then
   raise exception 'Se requiere un expediente sanitario y tributario aprobado';
  end if;
 end if;
 return new;
end $$;
revoke all on function antigaspi_verification_private.require_approved_dossier() from public,anon,authenticated;
create trigger business_requires_verification_test before insert or update on public.businesses for each row execute function antigaspi_verification_private.require_approved_dossier();
