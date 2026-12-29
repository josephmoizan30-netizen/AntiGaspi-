-- TEST ONLY: one opted-in client, one inbox copy per immediate customer simulation.
begin;
create schema antigaspi_comm_private;
revoke all on schema antigaspi_comm_private from public,anon,authenticated,service_role;
grant usage on schema antigaspi_comm_private to authenticated;
create table antigaspi_comm_private.pairings (
 user_id uuid primary key,
 code uuid unique not null,
 expires_at timestamptz not null
);
alter table antigaspi_comm_private.pairings enable row level security;
revoke all on antigaspi_comm_private.pairings from public,anon,authenticated,service_role;
alter table public.communication_campaigns_test add column test_delivered_at timestamptz;
create table public.communication_inbox_test (
 campaign_id uuid primary key references public.communication_campaigns_test(id),
 recipient_id uuid not null,
 sender_id uuid not null,
 title text not null,
 body text not null,
 delivered_at timestamptz not null default now()
);
alter table public.communication_inbox_test enable row level security;
revoke all on public.communication_inbox_test from public,anon,authenticated,service_role;
grant select(campaign_id,title,body,delivered_at) on public.communication_inbox_test to authenticated;
create policy communication_inbox_test_read on public.communication_inbox_test for select to authenticated
using (recipient_id=(select auth.uid()));
create index communication_inbox_test_recipient_idx on public.communication_inbox_test(recipient_id,delivered_at desc);
create index communication_inbox_test_sender_idx on public.communication_inbox_test(sender_id,delivered_at desc);
create function antigaspi_comm_private.pair_client() returns uuid
language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_code uuid:=gen_random_uuid();
begin
 if v_user is null or not exists(select 1 from public.profiles p join auth.users u on u.id=p.id where p.id=v_user and p.role='customer' and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)) then
 raise exception 'No autorizado' using errcode='42501'; end if;
 insert into antigaspi_comm_private.pairings(user_id,code,expires_at) values(v_user,v_code,now()+interval '15 minutes')
 on conflict(user_id) do update set code=excluded.code,expires_at=excluded.expires_at;
 return v_code;
end $$;
create function antigaspi_comm_private.deliver_client(p_campaign uuid,p_code uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare v_sender uuid:=auth.uid(); v_recipient uuid; v_campaign public.communication_campaigns_test%rowtype;
begin
 if v_sender is null or not public.enterprise_admin_access() then raise exception 'No autorizado' using errcode='42501'; end if;
 select * into v_campaign from public.communication_campaigns_test where id=p_campaign and created_by=v_sender and audience='customers' and scheduled_at is null and not cancelled for update;
 if not found then raise exception 'Campaña TEST no válida' using errcode='22023'; end if;
 if exists(select 1 from public.communication_inbox_test where campaign_id=p_campaign) then raise exception 'Campaña ya probada' using errcode='22023'; end if;
 select user_id into v_recipient from antigaspi_comm_private.pairings where code=p_code and expires_at>now() for update;
 if not found or not exists(select 1 from public.profiles p join auth.users u on u.id=p.id where p.id=v_recipient and p.role='customer' and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)) then raise exception 'Código TEST inválido o vencido' using errcode='22023'; end if;
 insert into public.communication_inbox_test(campaign_id,recipient_id,sender_id,title,body) values(p_campaign,v_recipient,v_sender,v_campaign.title,v_campaign.body);
 update public.communication_campaigns_test set test_delivered_at=now() where id=p_campaign;
 delete from antigaspi_comm_private.pairings where user_id=v_recipient;
 return true;
end $$;
revoke all on function antigaspi_comm_private.pair_client(),antigaspi_comm_private.deliver_client(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function antigaspi_comm_private.pair_client(),antigaspi_comm_private.deliver_client(uuid,uuid) to authenticated;
create function public.communication_pair_client_test() returns uuid language sql security invoker set search_path='' as $$ select antigaspi_comm_private.pair_client() $$;
create function public.communication_deliver_client_test(p_campaign uuid,p_code uuid) returns boolean language sql security invoker set search_path='' as $$ select antigaspi_comm_private.deliver_client(p_campaign,p_code) $$;
revoke all on function public.communication_pair_client_test(),public.communication_deliver_client_test(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.communication_pair_client_test(),public.communication_deliver_client_test(uuid,uuid) to authenticated;
commit;
