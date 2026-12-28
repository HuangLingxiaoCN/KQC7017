-- F3 tables are private. Clients can see only their own cache invalidation signal.
create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;
create schema f3;
revoke all on schema f3 from public, anon, authenticated;
set search_path=f3,extensions,public;
create table labs(id text primary key, name text not null);
create table staff(
 id text primary key, uid uuid unique references auth.users(id) on delete set null,
 lab text not null references labs, name text not null,
 role text not null check(role in ('manager','technician','integration')), active boolean not null default true
);
create table assets(
 id text primary key, lab text not null references labs, name text not null, asset_type text not null,
 calibration_valid_to date, holds text[] not null default '{}'
);
create table alert_policies(
 kind text primary key, reminder_lead interval not null, escalate_after interval not null
);
create table drafts(
 id uuid primary key default gen_random_uuid(), author text not null references staff,
 proposal jsonb not null, updated_at timestamptz not null default now()
);
create sequence plan_seq;
create table service_plans(
 id text primary key default 'P-'||nextval('plan_seq'), asset text not null references assets,
 kind text not null references alert_policies, owner_id text not null references staff,
 approved_by text not null references staff, approved_at timestamptz not null default now(),
 anchor date not null, months int not null check(months between 1 and 120),
 lead int not null check(lead between 0 and 90), active_to date,
 occurrence int not null default 0, next_due date not null,
 exclude using gist (asset with =, kind with =, daterange(anchor,active_to,'[)') with &&)
);
create table faults(
 id text primary key, asset text not null references assets, category text not null,
 priority text not null check(priority in ('Normal','High','Urgent')), target_at timestamptz not null,
 reported_at timestamptz not null default now()
);
create sequence task_seq start 101;
create table tasks(
 id text primary key default 'T-'||nextval('task_seq'), asset text not null references assets,
 kind text not null references alert_policies, plan_id text references service_plans,
 fault_id text unique references faults, original_due_at timestamptz not null,
 state text not null default 'Queued' check(state in ('Queued','Assigned','Pending verification','Rework required','Completed')),
 created_at timestamptz not null default now(), completed_at timestamptz, version int not null default 1,
 hold boolean not null default false, check(num_nonnulls(plan_id,fault_id)=1),
 unique(plan_id,original_due_at)
);
create sequence order_seq;
create table assignments(
 id text primary key, task_id text not null references tasks, technician text not null references staff,
 assigned_by text not null references staff, start_at timestamptz not null, end_at timestamptz not null,
 due_at timestamptz not null, issued_at timestamptz not null default now(), ended_at timestamptz,
 check(start_at<end_at and end_at<=due_at),
 exclude using gist(technician with =,tstzrange(start_at,end_at,'[)') with &&) where (ended_at is null)
);
create unique index single_active_order on assignments(task_id) where ended_at is null;
create table booking_previews(
 token uuid primary key default gen_random_uuid(), author text not null references staff,
 proposal jsonb not null, version int not null, expires timestamptz not null default now()+interval '10 minutes'
);
create table review_events(
 id uuid primary key, order_id text not null references assignments, kind text not null check(kind in ('Received','Passed','Failed')),
 event_at timestamptz not null, evidence_ref text not null, work_finished_at timestamptz, reason text
);
create table notices(
 id uuid primary key default gen_random_uuid(), task_id text not null references tasks, recipient text not null references staff,
 kind text not null, window_key text not null, due_at timestamptz not null, visible_at timestamptz not null default now(),
 sent_at timestamptz default now(), status text not null default 'Visible',
 unique(task_id,recipient,kind,window_key)
);
create table public.f3_changes(uid uuid primary key references auth.users(id) on delete cascade, revision uuid not null default gen_random_uuid());
alter table public.f3_changes enable row level security;
revoke all on public.f3_changes from public,anon,authenticated;
grant select on public.f3_changes to authenticated;
create policy personal_signal on public.f3_changes for select to authenticated using (uid=(select auth.uid()));
do $$
declare t record;
begin
 for t in select tablename from pg_tables where schemaname='f3' loop
   execute format('alter table f3.%I enable row level security',t.tablename);
 end loop;
 if exists(select from pg_publication where pubname='supabase_realtime') then
   alter publication supabase_realtime add table public.f3_changes;
 end if;
end $$;
create function f3.signal(scope text) returns void language plpgsql as $$
begin
 insert into public.f3_changes(uid) select uid from f3.staff where active and uid is not null and lab=scope order by uid
 on conflict(uid) do update set revision=gen_random_uuid();
 perform pg_notify('f3_refresh',scope);
end $$;
reset search_path;
