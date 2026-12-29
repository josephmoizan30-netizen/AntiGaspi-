-- TEST ONLY. This table stores campaign simulations; no dispatch, recipient lists or jobs.
begin;
create table public.communication_campaigns_test (
 id uuid primary key,
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 audience text not null check (audience in ('merchants','approved_merchants','customers')),
 title text not null check (char_length(btrim(title)) between 1 and 100),
 body text not null check (char_length(btrim(body)) between 1 and 500),
 scheduled_local timestamp without time zone,
 scheduled_at timestamptz generated always as (scheduled_local at time zone 'America/Santiago') stored,
 cancelled boolean not null default false
);
alter table public.communication_campaigns_test enable row level security;
revoke all on public.communication_campaigns_test from public,anon,authenticated,service_role;
grant select on public.communication_campaigns_test to authenticated;
grant insert (id,audience,title,body,scheduled_local) on public.communication_campaigns_test to authenticated;
grant update (cancelled) on public.communication_campaigns_test to authenticated;
create policy communication_test_read on public.communication_campaigns_test for select to authenticated
using ((select public.enterprise_admin_access()) and created_by=(select auth.uid()));
create policy communication_test_insert on public.communication_campaigns_test for insert to authenticated
with check ((select public.enterprise_admin_access()) and created_by=(select auth.uid()) and not cancelled
 and (scheduled_at is null or (scheduled_at>now() and scheduled_at<now()+interval '365 days')));
create policy communication_test_cancel on public.communication_campaigns_test for update to authenticated
using ((select public.enterprise_admin_access()) and created_by=(select auth.uid()) and not cancelled and scheduled_at>now())
with check ((select public.enterprise_admin_access()) and created_by=(select auth.uid()) and cancelled);
create index communication_test_owner_created_idx on public.communication_campaigns_test(created_by,created_at desc);
commit;
