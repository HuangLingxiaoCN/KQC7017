-- Public teaching sandbox. Independent tables, constraints, sequences, fixtures and
-- routines based on 0001–0007. Only the demo RPC and two revision signals are public.
create schema f3_demo;
revoke all on schema f3_demo from public, anon, authenticated;
set search_path=f3_demo,extensions,public;
create table labs(id text primary key, name text not null);
create table staff(
 id text primary key, uid uuid check(uid is null),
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

-- Only a synthetic refresh signal is published. Never send records through Realtime.
create table public.f3_demo_changes(lab text primary key, revision uuid not null default gen_random_uuid());
alter table public.f3_demo_changes enable row level security;
revoke all on public.f3_demo_changes from public,anon,authenticated;
grant select on public.f3_demo_changes to anon;
create policy demo_updates on public.f3_demo_changes for select to anon using(lab in ('EL','QA'));
do $$
declare t record;
begin
 for t in select tablename from pg_tables where schemaname='f3_demo' loop
   execute format('alter table f3_demo.%I enable row level security',t.tablename);
 end loop;
 if exists(select from pg_publication where pubname='supabase_realtime') then
   alter publication supabase_realtime add table public.f3_demo_changes;
 end if;
end $$;
create function f3_demo.signal(scope text) returns void language plpgsql as $$
begin
 insert into public.f3_demo_changes(lab) values(scope)
 on conflict(lab) do update set revision=gen_random_uuid();
end $$;
reset search_path;
-- The public RPC below fixes search_path and the Kuala Lumpur business clock.
set search_path=f3_demo,extensions,public;

create function f3_demo.plan_batch(actor staff, data jsonb, approve boolean) returns jsonb language plpgsql as $$
declare
 p jsonb; row_no int:=1; result jsonb:='[]'; seen text[]:='{}'; a assets; rules alert_policies;
 previous service_plans; due date; months_count int; lead_days int; saved text; key text;
begin
 if jsonb_typeof(data->'rows') is distinct from 'array' or jsonb_array_length(data->'rows') not between 1 and 100 then
   raise exception 'Submit between 1 and 100 plans.';
 end if;
 -- Serialize approvals in a lab, including two concurrent attempts to replace a plan.
 if approve then perform 1 from labs where id=actor.lab for update; end if;
 for p in select value from jsonb_array_elements(data->'rows') loop
   row_no:=row_no+1; saved:=null;
   select * into a from assets where id=p->>'asset' and lab=actor.lab;
   if not found then raise exception 'Unknown asset.'; end if;
   select * into rules from alert_policies where kind=p->>'kind' and kind<>'Repair';
   if not found then raise exception 'No maintenance policy for %.',coalesce(p->>'kind','this category'); end if;
   if not exists(select from staff where id=p->>'owner' and lab=actor.lab and active and role='technician') then
     raise exception 'Choose an active owner.'; end if;
   if coalesce(p->>'anchor','') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Enter the first due date.'; end if;
   due:=(p->>'anchor')::date; months_count:=(p->>'months')::int; lead_days:=(p->>'lead')::int;
   if months_count is null or months_count not between 1 and 120 or lead_days is null or lead_days not between 0 and 90
      or due not between current_date-366 and current_date+3650 then raise exception 'Check dates, interval and lead days.'; end if;
   key:=a.id||'/'||rules.kind;
   if key=any(seen) then raise exception 'Duplicate asset and category in this batch.'; end if;
   seen:=array_append(seen,key);
   select * into previous from service_plans where asset=a.id and kind=rules.kind and active_to is null;
   if previous.id is not null and (previous.id is distinct from p->>'replaces' or previous.anchor>=due or due<current_date)
      then raise exception 'Plan dates overlap. Revise % with a later date.',previous.id; end if;
   if p->>'replaces' is not null and previous.id is distinct from p->>'replaces' then raise exception 'Plan changed. Reload before revising.'; end if;
   if approve then
     update service_plans set active_to=due where id=previous.id;
     insert into service_plans(asset,kind,owner_id,approved_by,anchor,months,lead,next_due)
     values(a.id,rules.kind,p->>'owner',actor.id,due,months_count,lead_days,due) returning id into saved;
   end if;
   result:=result||jsonb_build_object('id',saved,'asset',a.id,'type',a.asset_type,'kind',rules.kind,
      'due',due,'release',due-lead_days,'reminder',rules.reminder_lead::text,'escalation',rules.escalate_after::text);
 end loop;
 if approve then delete from drafts where id=(data->>'draft')::uuid and author=actor.id; end if;
 return result;
exception when others then raise exception 'Row % · %',row_no,sqlerrm;
end $$;

-- FK checks take KEY SHARE on the asset. Avoid a conflicting lock upgrade.
set search_path=f3_demo,extensions,public;
create or replace function f3_demo.refresh_holds(asset_key text) returns void language plpgsql set search_path=pg_catalog,f3_demo,pg_temp set timezone='Asia/Kuala_Lumpur' as $$
begin
 perform 1 from assets where id=asset_key for no key update;
 update assets a set holds=array(
    select distinct reason from (
     select 'Calibration overdue' reason where a.calibration_valid_to < current_date
     union all select kind||' hold' from tasks where asset=a.id and hold and completed_at is null
    ) h order by reason
 ) where id=asset_key;
end $$;


-- Serialize only bookings for the same person, keeping the exclusion constraint as a backstop.
create or replace function f3_demo.book(actor staff, data jsonb, confirm_booking boolean) returns jsonb language plpgsql as $$
declare
 b booking_previews; t tasks; s staff; start_time timestamptz; end_time timestamptz; deadline timestamptz; wo text; n text;
begin
 if confirm_booking then
   delete from booking_previews where token=(data->>'token')::uuid and author=actor.id and expires>now() returning * into b;
   if not found then raise exception 'Preview expired. Preview again.'; end if;
   data:=b.proposal;
 end if;
 select q.* into t from tasks q join assets a on a.id=q.asset where q.id=data->>'task' and a.lab=actor.lab for update of q;
 if not found or t.state not in ('Queued','Rework required') or (confirm_booking and t.version<>b.version)
   then raise exception 'Task changed since preview. Refresh the queue.'; end if;
 select * into s from staff where id=data->>'technician' and lab=actor.lab and active and role='technician' for no key update;
 if not found then raise exception 'Technician ineligible. Choose another technician.'; end if;
 start_time:=(data->>'start')::timestamptz; end_time:=(data->>'end')::timestamptz; deadline:=(data->>'due')::timestamptz;
 if num_nonnulls(start_time,end_time,deadline)<>3 or not (start_time<end_time and end_time<=deadline)
    or not isfinite(deadline) or not isfinite(start_time) then raise exception 'Choose a valid slot ending by the working deadline.'; end if;
 if exists(select from assignments where technician=s.id and ended_at is null and start_at<end_time and end_at>start_time)
    then raise exception 'Slot unavailable. Choose another time.'; end if;
 if not confirm_booking then
   insert into booking_previews(author,proposal,version) values(actor.id,data,t.version) returning * into b;
   return jsonb_build_object('token',b.token,'name',s.name,'expires',b.expires);
 end if;
 n:=nextval('order_seq')::text; wo:='WO-'||lpad(n,greatest(3,length(n)),'0');
 insert into assignments(id,task_id,technician,assigned_by,start_at,end_at,due_at)
 values(wo,t.id,s.id,actor.id,start_time,end_time,deadline);
 update notices set status='Resolved' where task_id=t.id and status='Visible';
 update tasks set version=version+1,state='Assigned' where id=t.id;
 return jsonb_build_object('id',wo);
exception when exclusion_violation then raise exception 'Slot unavailable. Choose another time.';
end $$;
create function f3_demo.intake(actor staff,d jsonb) returns jsonb language plpgsql as $$
declare tid text; fid text:=trim(d->>'id'); target timestamptz:=(d->>'target')::timestamptz;
begin
 if not exists(select from assets where id=d->>'asset' and lab=actor.lab)
    or coalesce(fid,'') !~ '^[A-Za-z0-9_-]{2,50}$' or target is null or not isfinite(target)
    or nullif(trim(d->>'category'),'') is null then raise exception 'Invalid fault ticket or asset.'; end if;
 insert into faults(id,asset,category,priority,target_at) values(fid,d->>'asset',d->>'category',d->>'priority',target)
 on conflict(id) do nothing;
 if not found then
   select t.id into tid from tasks t join faults f on f.id=t.fault_id
   where f.id=fid and f.asset=d->>'asset' and f.target_at=target and f.category=d->>'category' and f.priority=d->>'priority';
   if not found then raise exception 'Fault ID already used.'; end if;
 else
   insert into tasks(asset,kind,fault_id,original_due_at,hold) values(d->>'asset','Repair',fid,target,true) returning id into tid;
   perform refresh_holds(d->>'asset');
 end if;
 return jsonb_build_object('id',tid);
end $$;

create function f3_demo.review(actor staff,d jsonb) returns jsonb language plpgsql as $$
declare w assignments; ev uuid:=(d->>'event')::uuid; verdict text:=d->>'kind'; aid text; ts timestamptz:=coalesce((d->>'at')::timestamptz,clock_timestamp());
begin
 select x.* into w from assignments x join tasks t on t.id=x.task_id join assets a on a.id=t.asset
 where x.id=d->>'order' and a.lab=actor.lab for update of x;
 if not found then raise exception 'Unknown work order.'; end if;
 if exists(select from review_events where id=ev and order_id=w.id and kind=verdict) then
   return '{"result":"Duplicate ignored"}'; end if;
 if w.ended_at is not null or ts<w.issued_at or ts>clock_timestamp()+interval '1 minute'
    or exists(select from review_events where order_id=w.id and event_at>ts) then raise exception 'Stale event or closed work order.'; end if;
 if nullif(trim(d->>'evidence'),'') is null or (verdict='Failed' and nullif(trim(d->>'reason'),'') is null)
 then raise exception 'Supply evidence and a reason for failure.'; end if;
 insert into review_events(id,order_id,kind,event_at,evidence_ref,reason,work_finished_at)
 values(ev,w.id,verdict,ts,d->>'evidence',case when verdict='Failed' then d->>'reason' end,(d->>'finished')::timestamptz);
 if verdict<>'Received' then
   update assignments set ended_at=ts where id=w.id;
   update notices set status='Resolved' where task_id=w.task_id and status='Visible';
 end if;
 update tasks set version=version+1,state=case verdict when 'Passed' then 'Completed' when 'Failed' then 'Rework required' else 'Pending verification' end,
   completed_at=case when verdict='Passed' then ts end,hold=case when verdict='Passed' then false else hold end
   where id=w.task_id returning asset into aid;
 if verdict='Failed' then
   insert into notices(task_id,recipient,kind,window_key,due_at)
   select w.task_id,id,'Rework required',w.id,w.due_at from staff where role='manager' and lab=actor.lab and active;
 end if;
 perform refresh_holds(aid);
 return jsonb_build_object('result',verdict);
end $$;

create function f3_demo.tick() returns void language plpgsql security definer
 set search_path=pg_catalog,f3_demo,pg_temp set timezone='Asia/Kuala_Lumpur' as $$
declare p service_plans; a assets; l labs; dirty boolean; released int;
begin
 if not pg_try_advisory_xact_lock(701708) then return; end if;
 delete from booking_previews where expires<now();
 for l in select * from labs loop
   dirty:=false;
   for p in select x.* from service_plans x join assets e on e.id=x.asset where e.lab=l.id and x.next_due-x.lead<=current_date
     and (x.active_to is null or x.next_due<x.active_to) for update of x loop
     released:=0;
     while p.next_due-p.lead<=current_date and (p.active_to is null or p.next_due<p.active_to) and released<48 loop
       insert into tasks(asset,plan_id,original_due_at,kind,hold)
       values(p.asset,p.id,p.next_due+time '17:00',p.kind,false) on conflict do nothing;
       p.occurrence:=p.occurrence+1; released:=released+1;
       p.next_due:=(p.anchor+make_interval(months=>p.months*p.occurrence))::date;
       dirty:=true;
     end loop;
     update service_plans set occurrence=p.occurrence,next_due=p.next_due where id=p.id;
   end loop;
   for a in select * from assets where lab=l.id and calibration_valid_to<current_date and not ('Calibration overdue'=any(holds)) loop
     perform refresh_holds(a.id);dirty:=true;
   end loop;
   insert into notices(task_id,recipient,kind,window_key,due_at)
    select t.id,s.id,case when s.role='manager' then 'Escalation' else 'Reminder' end,
     coalesce(w.id,t.id),coalesce(w.due_at,t.original_due_at)
    from tasks t join assets e on e.id=t.asset join alert_policies ap on ap.kind=t.kind
    left join assignments w on w.task_id=t.id and w.ended_at is null
    join staff s on s.lab=e.lab and s.active
    where e.lab=l.id and t.completed_at is null and
    ((s.id=w.technician and now()>=w.due_at-ap.reminder_lead) or
     (s.role='manager' and now()>=coalesce(w.due_at,t.original_due_at)+ap.escalate_after))
    on conflict do nothing;
   if found or dirty then perform signal(l.id); end if;
 end loop;
end $$;
revoke execute on function f3_demo.tick() from public,anon,authenticated;
reset search_path;
set search_path=f3_demo,extensions,public;
-- One consistent snapshot per request. A technician never receives another technician's attempt.
create function f3_demo.dashboard(actor staff) returns jsonb language sql stable as $$
 with visible as (
  select t.*, a.holds,a.name asset_name,coalesce(f.priority,'Normal') priority,f.category
  from tasks t join assets a on a.id=t.asset left join faults f on f.id=t.fault_id
  where a.lab=actor.lab and (actor.role<>'technician' or exists(
    select from assignments w where w.task_id=t.id and w.technician=actor.id))
 ), orders as (
  select w.*,s.name technician_name from assignments w join visible v on v.id=w.task_id join staff s on s.id=w.technician
  where actor.role<>'technician' or w.technician=actor.id
 )
 select jsonb_build_object(
  'user',to_jsonb(actor)-'uid','lab',(select name from labs where id=actor.lab),'today',current_date,
  'tasks',array(select to_jsonb(v) from visible v order by v.completed_at nulls first,v.original_due_at,v.id),
  'orders',array(select to_jsonb(w) from orders w order by issued_at desc),
  'events',array(select to_jsonb(e) from review_events e join orders w on w.id=e.order_id order by event_at desc),
  'notices',array(select to_jsonb(n) from notices n where n.recipient=actor.id and status='Visible' order by visible_at desc),
  'assets',array(select to_jsonb(a) from assets a where a.lab=actor.lab and actor.role<>'technician' order by id),
  'people',array(select to_jsonb(s)-'uid' from staff s where s.lab=actor.lab and actor.role='manager' and s.role='technician' and active order by s.name),
  'plans',array(select to_jsonb(p) from service_plans p join assets a on a.id=p.asset where a.lab=actor.lab and actor.role='manager' order by p.approved_at desc),
  'drafts',array(select to_jsonb(d) from drafts d where d.author=actor.id and actor.role='manager' order by d.updated_at desc),
  'policies',array(select to_jsonb(ap) from alert_policies ap where actor.role='manager' order by kind)
 )
$$;

-- All demo identities are public personas. No path to the original staff or Auth tables.
create function public.f3_demo_api(persona text, action text, payload jsonb default '{}') returns jsonb
 language plpgsql security definer set search_path=pg_catalog,f3_demo,pg_temp set timezone='Asia/Kuala_Lumpur' as $$
declare actor staff; result jsonb; draft_key uuid;
begin
 select * into actor from staff where id=persona and active and lab in ('EL','QA') and uid is null;
 if not found then raise exception 'Unknown demo profile.' using errcode='42501'; end if;
 if action='dashboard' then return dashboard(actor); end if;
 if octet_length(payload::text)>80000 then raise exception 'Request too large.'; end if;
 if (action not in ('preview_plan','approve') and octet_length(payload::text)>2048)
    or (action='save_draft' and exists(select 1 from jsonb_each(payload->'proposal') e where jsonb_typeof(e.value) not in ('string','number','null')))
    or length(payload->>'category')>100 or length(payload->>'evidence')>100 or length(payload->>'reason')>200
    then raise exception 'Invalid demo input.'; end if;
 if action='review' then payload:=payload-'at'-'finished'; end if;
 if action in ('preview_booking','fault') and exists (
  select 1 from jsonb_each_text(payload) f where f.key in ('target','start','end','due')
  and f.value::timestamptz not between current_date-366 and current_date+3651
 ) then raise exception 'Use a date within the demo period.'; end if;
 if action in ('fault','review','confirm','approve','save_draft','preview_booking') then
   if (action='fault' and (select count(*) from faults)>=500)
      or (action='review' and (select count(*) from review_events)>=2000)
      or (action='confirm' and (select count(*) from assignments)>=1000)
      or (action='approve' and (select count(*) from service_plans)>=200)
      or (action='save_draft' and payload->>'id' is null and (select count(*) from drafts)>=100)
      or (action='preview_booking' and (select count(*) from booking_previews)>=200)
     then raise exception 'Demo capacity reached.'; end if;
 end if;
 if actor.role='manager' then
   case action
    when 'save_draft' then
      if jsonb_typeof(payload->'proposal') is distinct from 'object' then raise exception 'Invalid draft.'; end if;
      if payload->>'id' is null then
        insert into drafts(author,proposal) values(actor.id,payload->'proposal') returning id into draft_key;
      else
        update drafts set proposal=payload->'proposal',updated_at=now() where id=(payload->>'id')::uuid and author=actor.id returning id into draft_key;
        if not found then raise exception 'Draft unavailable.'; end if;
      end if;
      result:=jsonb_build_object('id',draft_key);
    when 'delete_draft' then
      delete from drafts where author=actor.id and id=(payload->>'id')::uuid;
      if not found then raise exception 'Draft unavailable.'; end if;
      result:='{}';
    when 'preview_plan' then return plan_batch(actor,payload,false);
    when 'approve' then result:=plan_batch(actor,payload,true);
    when 'preview_booking' then return book(actor,payload,false);
    when 'confirm' then result:=book(actor,payload,true);
    else raise exception 'Action not permitted.' using errcode='42501';
   end case;
 elsif actor.role='integration' and action='fault' then result:=intake(actor,payload);
 elsif actor.role='integration' and action='review' then result:=review(actor,payload);
 else raise exception 'Action not permitted.' using errcode='42501';
 end if;
 perform signal(actor.lab);
 return result;
end $$;
revoke all on all functions in schema f3_demo from public,anon,authenticated;

revoke all on function public.f3_demo_api(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.f3_demo_api(text,text,jsonb) to anon;
reset search_path;
-- Independent fixtures. The default technician has an example on first visit.
set search_path=f3_demo,public;
set timezone='Asia/Kuala_Lumpur';
insert into labs values('EL','Electronics Lab');
insert into staff(id,lab,name,role,active) values
 ('M1','EL','Nadia Tan','manager',true),('M2','EL','H. Wong','manager',true),
 ('T1','EL','A. Lim','technician',true),('T2','EL','S. Raj','technician',true),
 ('T3','EL','B. Lee','technician',false),('FX','EL','Integration desk','integration',true);
insert into assets(id,lab,name,asset_type,calibration_valid_to) values
 ('OSC-04','EL','Oscilloscope','Measurement',current_date-5),
 ('PS-02','EL','DC power supply','Power',current_date+100),
 ('GEN-06','EL','Signal generator','Signal source',current_date+70),
 ('DMM-08','EL','Digital multimeter','Measurement',current_date+30),
 ('SA-03','EL','Spectrum analyser','Measurement',current_date+150),
 ('FG-11','EL','Function generator','Signal source',current_date+60);
insert into alert_policies values('Repair','1 day','1 hour'),('Calibration','2 days','1 hour'),('Preventive','1 day','2 hours');
insert into service_plans(id,asset,kind,owner_id,approved_by,anchor,months,lead,occurrence,next_due)
 values ('P-18','PS-02','Preventive','T1','M1',current_date+2,6,7,1,(current_date+2+interval '6 months')::date),
 ('P-09','GEN-06','Calibration','T1','M1',current_date-1,3,7,1,(current_date-1+interval '3 months')::date);
insert into faults(id,asset,category,priority,target_at) values
 ('F-72','OSC-04','Intermittent display','High',current_date+1+time '17:00'),
 ('F-81','DMM-08','Probe connection','Normal',current_date+3+time '14:00'),
 ('F-90','SA-03','Cooling fan','High',current_date+1+time '16:00'),
 ('F-92','FG-11','Output drift','Normal',current_date+4+time '16:00');
insert into tasks(id,asset,kind,fault_id,original_due_at,hold)
 select case id when 'F-72' then 'T-014' when 'F-81' then 'T-017' when 'F-90' then 'T-018' else 'T-019' end,
 asset,'Repair',id,target_at,true from faults;
insert into tasks(id,asset,kind,plan_id,original_due_at,state) values
 ('T-015','PS-02','Preventive','P-18',current_date+2+time '17:00','Queued'),
 ('T-016','GEN-06','Calibration','P-09',current_date-1+time '17:00','Assigned');
insert into assignments(id,task_id,technician,assigned_by,start_at,end_at,due_at,issued_at) values
 ('WO-000','T-016','T1','M1',current_date-1+time '09:00',current_date-1+time '10:00',current_date-1+time '16:00',current_date-2);
alter sequence plan_seq restart with 101;
select refresh_holds(id) from assets;
select tick();
reset search_path;
reset timezone;
-- Separate lab for repeatable live checks, never shares staff with the walkthrough.
insert into f3_demo.labs values('QA','Validation Lab');
insert into f3_demo.staff(id,lab,name,role) values
 ('QM1','QA','QA Manager A','manager'),('QM2','QA','QA Manager B','manager'),
 ('QT1','QA','QA Technician A','technician'),('QT2','QA','QA Technician B','technician'),('QFX','QA','QA Bridge','integration');
insert into f3_demo.assets(id,lab,name,asset_type,calibration_valid_to) values
 ('QA-OSC','QA','QA Oscilloscope','Measurement',current_date-1),
 ('QA-DMM','QA','QA Meter','Measurement',current_date+30);
select f3_demo.refresh_holds('QA-OSC');
notify pgrst, 'reload schema';
