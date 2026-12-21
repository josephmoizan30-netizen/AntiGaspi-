-- TEST-only growth statistics, without device identifiers or financial changes.
create table antigaspi_admin_private.install_confirmations (
 user_id uuid primary key references public.profiles(id) on delete cascade,
 confirmed_at timestamptz not null default clock_timestamp()
);
alter table antigaspi_admin_private.install_confirmations enable row level security;
revoke all on antigaspi_admin_private.install_confirmations from public,anon,authenticated,service_role;
create index install_confirmed_at_idx on antigaspi_admin_private.install_confirmations(confirmed_at);

create function public.antigaspi_install_confirmation(p_confirm boolean) returns boolean
language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or p_confirm is null or not exists(
  select 1 from public.profiles p join auth.users u on u.id=p.id
  where p.id=v_user and p.role in ('customer','merchant') and u.email_confirmed_at is not null
  and coalesce(u.is_anonymous,false)=false
 ) then raise exception 'No autorizado' using errcode='42501'; end if;
 if p_confirm then
  insert into antigaspi_admin_private.install_confirmations(user_id) values(v_user) on conflict(user_id) do nothing;
 else
  delete from antigaspi_admin_private.install_confirmations where user_id=v_user;
 end if;
 return p_confirm;
end $$;
revoke all on function public.antigaspi_install_confirmation(boolean) from public,anon,authenticated,service_role;
grant execute on function public.antigaspi_install_confirmation(boolean) to authenticated;

create function public.enterprise_admin_analytics(p_from date,p_to date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_start timestamptz; v_end timestamptz; v_result jsonb;
begin
 if not antigaspi_admin_private.authorized() then raise exception 'No autorizado' using errcode='42501'; end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 then raise exception 'Rango inválido'; end if;
 v_start:=p_from::timestamp at time zone 'America/Santiago';
 v_end:=(p_to+1)::timestamp at time zone 'America/Santiago';
 select jsonb_build_object(
  'mode','TEST',
  'accounts',(select jsonb_build_object('total',count(*),'customers',count(*) filter(where role='customer'),'merchants',count(*) filter(where role='merchant')) from public.profiles where role in ('customer','merchant')),
  'registrations',(select jsonb_build_object('total',count(*),'customers',count(*) filter(where role='customer'),'merchants',count(*) filter(where role='merchant')) from public.profiles where role in ('customer','merchant') and created_at>=v_start and created_at<v_end),
  'installations',(select jsonb_build_object('total',count(*),'customers',count(*) filter(where p.role='customer'),'merchants',count(*) filter(where p.role='merchant'),'period',count(*) filter(where i.confirmed_at>=v_start and i.confirmed_at<v_end)) from antigaspi_admin_private.install_confirmations i join public.profiles p on p.id=i.user_id where p.role in ('customer','merchant')),
  'businesses',(select jsonb_build_object('active',count(*) filter(where is_active=true),'inactive',count(*) filter(where is_active is not true)) from public.businesses),
  'active_customers',(select count(distinct o.customer_id) from public.orders o where o.created_at>=v_start and o.created_at<v_end and o.status in ('pending','paid','collected')),
  'daily',coalesce((select jsonb_agg(to_jsonb(d) order by d.day) from (select (created_at at time zone 'America/Santiago')::date as day,count(*) filter(where role='customer') customers,count(*) filter(where role='merchant') merchants from public.profiles where role in ('customer','merchant') and created_at>=v_start and created_at<v_end group by 1) d),'[]'::jsonb),
  'cities',coalesce((select jsonb_agg(to_jsonb(c) order by c.sales desc,c.city) from (select coalesce(nullif(btrim(b.city),''),'Sin ciudad') city,count(*) sales,sum(l.gross) gross from antigaspi_admin_private.ledger l join public.businesses b on b.id=l.business_id join public.payments p on p.id=l.payment_id join public.orders o on o.id=l.order_id where l.mode='TEST' and l.event='sale' and p.status='approved' and o.status in ('paid','collected') and l.occurred_at>=v_start and l.occurred_at<v_end and not exists(select 1 from antigaspi_admin_private.ledger r where r.payment_id=l.payment_id and r.event='refund') group by 1 order by sales desc,city limit 20) c),'[]'::jsonb)
 ) into v_result;
 return v_result;
end $$;
revoke all on function public.enterprise_admin_analytics(date,date) from public,anon,authenticated,service_role;
grant execute on function public.enterprise_admin_analytics(date,date) to authenticated;
