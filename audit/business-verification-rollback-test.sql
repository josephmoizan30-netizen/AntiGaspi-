-- TEST only; runs a disposable fixture inside a rolled-back subtransaction.
-- Uses storage metadata fixtures, NOT actual file uploads. Never run against production.
do $$
declare m uuid; a uuid; outsider uuid; b uuid:=gen_random_uuid(); d uuid; d2 uuid; o uuid; n int;
begin
 select user_id into strict a from antigaspi_admin_private.admins limit 1;
 select id into strict m from public.profiles where role='merchant' order by (id=a) limit 1;
 select id into strict outsider from public.profiles where id<>m and id<>a limit 1;
 begin
  insert into public.businesses(id,owner_id,name,address,city,is_active) values(b,m,'TEST verification rollback','TEST address','Santiago',false);
  begin
    update public.businesses set is_active=true where id=b;
    raise exception 'activation bypass' using errcode='ZX001';
  exception when raise_exception then
    if sqlerrm not like 'Se requiere%' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub',m::text,true);
  execute 'set local role authenticated';

  begin
   insert into public.offers(business_id,title,original_price,sale_price,quantity,pickup_start,pickup_end,is_active) values(b,'TEST rollback offer',1000,500,1,now()+interval '1 hour',now()+interval '2 hours',true);
   raise exception 'unverified publication allowed' using errcode='ZX001';
  exception when insufficient_privilege then null; end;
  d:=public.start_business_verification_test(b,'12345678-5');
  begin
    perform public.submit_business_verification_test(d,false);
    raise exception 'incomplete accepted' using errcode='ZX001';
  exception when raise_exception then
    if sqlerrm<>'Faltan documentos' then raise; end if;
  end;
  insert into storage.objects(bucket_id,name) values('business-verification-test',d::text||'/sanitary'),('business-verification-test',d::text||'/tax');
  select count(*) into n from storage.objects where bucket_id='business-verification-test' and name in(d::text||'/sanitary',d::text||'/tax');
  if n<>2 then raise exception 'owner cannot see objects'; end if;
  perform public.submit_business_verification_test(d,false);

  begin
   insert into public.offers(business_id,title,original_price,sale_price,quantity,pickup_start,pickup_end,is_active) values(b,'TEST rollback offer',1000,500,1,now()+interval '1 hour',now()+interval '2 hours',true);
   raise exception 'pending publication allowed' using errcode='ZX001';
  exception when insufficient_privilege then null; end;
  if m<>a then
   begin
    perform public.review_business_verification_test(d,true,null);
    raise exception 'merchant approved own dossier' using errcode='ZX001';
   exception when insufficient_privilege then null; end;
  end if;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  execute 'set local role authenticated';
  select count(*) into n from public.business_verifications_test where id=d;
  if n<>0 then raise exception 'outsider dossier access'; end if;
  select count(*) into n from storage.objects where bucket_id='business-verification-test' and name in(d::text||'/sanitary',d::text||'/tax');
  if n<>0 then raise exception 'outsider document access'; end if;
  begin
   insert into storage.objects(bucket_id,name) values('business-verification-test',d::text||'/evil');
   raise exception 'outsider upload allowed' using errcode='ZX001';
  exception when insufficient_privilege then null; end;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub',a::text,true);
  execute 'set local role authenticated';
  select count(*) into n from public.business_verifications_test where id=d and status='pending';
  if n<>1 then raise exception 'admin cannot read pending'; end if;
  select count(*) into n from storage.objects where bucket_id='business-verification-test' and name in(d::text||'/sanitary',d::text||'/tax');
  if n<>2 then raise exception 'admin cannot read docs'; end if;
  begin
   perform public.review_business_verification_test(d,false,' ');
   raise exception 'empty rejection allowed' using errcode='ZX001';
  exception when raise_exception then
   if sqlerrm<>'Decisión inválida' then raise; end if;
  end;
  perform public.review_business_verification_test(d,false,'TEST: documento ilegible');
  execute 'reset role';
  perform set_config('request.jwt.claim.sub',m::text,true);
  execute 'set local role authenticated';
  if not exists(select 1 from public.business_verifications_test where id=d and status='rejected' and review_note='TEST: documento ilegible') then raise exception 'reason not visible'; end if;

  begin
   insert into public.offers(business_id,title,original_price,sale_price,quantity,pickup_start,pickup_end,is_active) values(b,'TEST rollback offer',1000,500,1,now()+interval '1 hour',now()+interval '2 hours',true);
   raise exception 'rejected publication allowed' using errcode='ZX001';
  exception when insufficient_privilege then null; end;
  d2:=public.start_business_verification_test(b,'12345678-5');
  if d2=d then raise exception 'new dossier reused rejected id'; end if;
  insert into storage.objects(bucket_id,name) values('business-verification-test',d2::text||'/sanitary'),('business-verification-test',d2::text||'/tax');
  perform public.submit_business_verification_test(d2,false);
  execute 'reset role';
  perform set_config('request.jwt.claim.sub',a::text,true);
  execute 'set local role authenticated';
  perform public.review_business_verification_test(d2,true,'TEST');
  execute 'reset role';
  if exists(select 1 from public.businesses where id=b and is_active) then raise exception 'approval auto-activated business'; end if;
  perform set_config('request.jwt.claim.sub',m::text,true);
  execute 'set local role authenticated';
  begin
   insert into public.offers(business_id,title,original_price,sale_price,quantity,pickup_start,pickup_end,is_active) values(b,'TEST rollback offer',1000,500,1,now()+interval '1 hour',now()+interval '2 hours',true);
   raise exception 'approved but inactive publication allowed' using errcode='ZX001';
  exception when insufficient_privilege then null; end;

  execute 'reset role';
  perform set_config('request.jwt.claim.sub',a::text,true);
  execute 'set local role authenticated';
  perform public.enterprise_admin_business(b,true);
  execute 'reset role';
  if not exists(select 1 from public.businesses where id=b and is_active) then raise exception 'activation failed'; end if;
  perform set_config('request.jwt.claim.sub',m::text,true);
  execute 'set local role authenticated';
  insert into public.offers(business_id,title,original_price,sale_price,quantity,pickup_start,pickup_end,is_active) values(b,'TEST rollback offer',1000,500,1,now()+interval '1 hour',now()+interval '2 hours',true) returning id into o;
  if o is null then raise exception 'approved and active publication failed'; end if;
  update public.offers set is_active=false where id=o;
  if not found then raise exception 'offer disabling failed'; end if;
  update public.offers set is_active=true where id=o;
  if not found then raise exception 'verified offer reactivation failed'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub',a::text,true);
  execute 'set local role authenticated';
  perform public.enterprise_admin_business(b,false);
  execute 'reset role';
  perform set_config('request.jwt.claim.sub',m::text,true);
  execute 'set local role authenticated';
  update public.offers set is_active=false where id=o;
  if not found then raise exception 'unverified offer disabling failed'; end if;
  begin
   update public.offers set is_active=true where id=o;
   raise exception 'inactive business offer reactivation allowed' using errcode='ZX001';
  exception when insufficient_privilege then null; end;
  execute 'reset role';
  raise exception 'ROLLBACK TEST FIXTURES' using errcode='ZX999';
 exception when sqlstate 'ZX999' then null;
 end;
end $$;