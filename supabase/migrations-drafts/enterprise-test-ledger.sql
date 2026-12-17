-- AntiGaspi Enterprise: TEST only; no historical backfill, no bank transfers.
create schema antigaspi_admin_private;
revoke all on schema antigaspi_admin_private from public,anon,authenticated,service_role;
create table antigaspi_admin_private.admins (
 user_id uuid primary key references auth.users(id) on delete cascade,
 granted_at timestamptz not null default now()
);
create table antigaspi_admin_private.config (
 singleton boolean primary key default true check(singleton), started_at timestamptz not null default clock_timestamp()
);
insert into antigaspi_admin_private.config default values;
create table antigaspi_admin_private.ledger (
 payment_id uuid not null references public.payments(id),
 event text not null check(event in ('sale','refund')),
 order_id uuid not null references public.orders(id),
 business_id uuid not null references public.businesses(id),
 occurred_at timestamptz not null default clock_timestamp(),
 gross integer not null check(gross<>0),
 commission integer not null,
 merchant integer not null,
 mode text not null default 'TEST' check(mode='TEST'),
 primary key(payment_id,event),
 check(gross=commission+merchant),
 check((event='sale' and gross>0 and commission>=0 and merchant>=0) or (event='refund' and gross<0 and commission<=0 and merchant<=0))
);
create index ledger_occurred_idx on antigaspi_admin_private.ledger(occurred_at);
create index ledger_business_idx on antigaspi_admin_private.ledger(business_id);
create index ledger_order_idx on antigaspi_admin_private.ledger(order_id);
create table antigaspi_admin_private.business_audit (
 id uuid primary key default gen_random_uuid(), actor uuid not null, business_id uuid not null,
 old_active boolean, new_active boolean not null, occurred_at timestamptz not null default clock_timestamp()
);
alter table antigaspi_admin_private.admins enable row level security;
alter table antigaspi_admin_private.config enable row level security;
alter table antigaspi_admin_private.ledger enable row level security;
alter table antigaspi_admin_private.business_audit enable row level security;
revoke all on all tables in schema antigaspi_admin_private from public,anon,authenticated,service_role;
create function antigaspi_admin_private.capture_payment() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_business uuid; v_total integer; v_commission integer; v_sale antigaspi_admin_private.ledger%rowtype;
begin
 if old.status='pending' and new.status='approved' and new.provider='webpay'
 and new.buy_order ~ '^AGTEST-[0-9a-f]{19}$'
 and new.created_at >= (select started_at from antigaspi_admin_private.config where singleton)
 then
   select f.business_id,o.total_amount into strict v_business,v_total from public.orders o join public.offers f on f.id=o.offer_id where o.id=new.order_id;
   if v_total<>new.amount then raise exception 'Importe inconsistente'; end if;
   v_commission:=round(new.amount::numeric*0.15)::integer;
   insert into antigaspi_admin_private.ledger(payment_id,event,order_id,business_id,gross,commission,merchant)
   values(new.id,'sale',new.order_id,v_business,new.amount,v_commission,new.amount-v_commission)
   on conflict(payment_id,event) do nothing;
 elsif old.status='approved' and new.status='refunded' then
   select * into v_sale from antigaspi_admin_private.ledger where payment_id=new.id and event='sale';
   if found then
     insert into antigaspi_admin_private.ledger(payment_id,event,order_id,business_id,gross,commission,merchant)
     values(new.id,'refund',v_sale.order_id,v_sale.business_id,-v_sale.gross,-v_sale.commission,-v_sale.merchant)
     on conflict(payment_id,event) do nothing;
   end if;
 end if;
 return new;
end $$;
revoke all on function antigaspi_admin_private.capture_payment() from public,anon,authenticated,service_role;
create trigger antigaspi_admin_capture after update of status on public.payments
for each row when(old.status is distinct from new.status) execute function antigaspi_admin_private.capture_payment();
create function antigaspi_admin_private.authorized() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from antigaspi_admin_private.admins a join auth.users u on u.id=a.user_id
 where a.user_id=auth.uid() and u.email_confirmed_at is not null and coalesce(u.is_anonymous,false)=false)
$$;
revoke all on function antigaspi_admin_private.authorized() from public,anon,authenticated,service_role;
create function public.enterprise_admin_access() returns boolean
language sql stable security definer set search_path='' as $$ select antigaspi_admin_private.authorized() $$;
revoke all on function public.enterprise_admin_access() from public,anon,authenticated,service_role;
grant execute on function public.enterprise_admin_access() to authenticated;
create function public.enterprise_admin_report(p_from date,p_to date,p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_start timestamptz; v_end timestamptz; v_result jsonb;
begin
 if not antigaspi_admin_private.authorized() then raise exception 'No autorizado' using errcode='42501'; end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 or p_offset is null or p_offset<0 then raise exception 'Rango inválido'; end if;
 v_start:=p_from::timestamp at time zone 'America/Santiago';
 v_end:=(p_to+1)::timestamp at time zone 'America/Santiago';
 select jsonb_build_object(
 'mode','TEST',
 'started_at',(select started_at from antigaspi_admin_private.config where singleton),
 'totals',(select jsonb_build_object('gross',coalesce(sum(gross),0),'commission',coalesce(sum(commission),0),'merchant',coalesce(sum(merchant),0),'sales',count(*) filter(where event='sale'),'refunds',count(*) filter(where event='refund')) from antigaspi_admin_private.ledger where occurred_at>=v_start and occurred_at<v_end),
 'count',(select count(*) from antigaspi_admin_private.ledger where occurred_at>=v_start and occurred_at<v_end),
 'entries',coalesce((select jsonb_agg(to_jsonb(x) order by x.occurred_at desc,x.payment_id,x.event) from (select l.*,b.name as business_name from antigaspi_admin_private.ledger l join public.businesses b on b.id=l.business_id where occurred_at>=v_start and occurred_at<v_end order by occurred_at desc,payment_id,event limit 50 offset p_offset) x),'[]'::jsonb),
 'businesses',coalesce((select jsonb_agg(to_jsonb(b) order by b.name,b.id) from (select id,name,city,is_active from public.businesses) b),'[]'::jsonb),
 'settlements',coalesce((select jsonb_agg(to_jsonb(s) order by s.business_name,s.business_id) from (select l.business_id,b.name business_name,count(*) sales,sum(l.merchant) merchant from antigaspi_admin_private.ledger l join public.businesses b on b.id=l.business_id join public.orders o on o.id=l.order_id join public.payments p on p.id=l.payment_id where l.event='sale' and o.status='collected' and p.status='approved' and not exists(select 1 from antigaspi_admin_private.ledger r where r.payment_id=l.payment_id and r.event='refund') and l.occurred_at>=v_start and l.occurred_at<v_end group by l.business_id,b.name) s),'[]'::jsonb)
 ) into v_result;
 return v_result;
end $$;
revoke all on function public.enterprise_admin_report(date,date,integer) from public,anon,authenticated,service_role;
grant execute on function public.enterprise_admin_report(date,date,integer) to authenticated;
create function public.enterprise_admin_business(p_business uuid,p_active boolean) returns boolean
language plpgsql security definer set search_path='' as $$
declare v_old boolean;
begin
 if not antigaspi_admin_private.authorized() then raise exception 'No autorizado' using errcode='42501'; end if;
 if p_active is null then raise exception 'Estado inválido'; end if;
 select is_active into v_old from public.businesses where id=p_business for update;
 if not found then raise exception 'Comercio no encontrado'; end if;
 if v_old is distinct from p_active then
   update public.businesses set is_active=p_active where id=p_business;
   insert into antigaspi_admin_private.business_audit(actor,business_id,old_active,new_active) values(auth.uid(),p_business,v_old,p_active);
 end if;
 return true;
end $$;
revoke all on function public.enterprise_admin_business(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.enterprise_admin_business(uuid,boolean) to authenticated;
