begin;
set local search_path=f3_demo,pg_catalog,pg_temp;

-- Retain imported reference numbers without exposing two IDs for one job.
alter table faults add column legacy_id text;
alter table tasks alter constraint tasks_fault_id_fkey deferrable initially deferred;
update faults f set legacy_id=f.id,id=t.id from tasks t where t.fault_id=f.id and f.id<>t.id;
update tasks set fault_id=id where fault_id<>id;
set constraints all immediate;
alter table tasks add constraint shared_ticket_number check(fault_id is null or id=fault_id);

create function work_time(at_time timestamptz) returns boolean language sql immutable strict as $$
 select (at_time at time zone 'Asia/Kuala_Lumpur')::time between time '08:00' and time '20:00'
$$;
create function check_task_time() returns trigger language plpgsql as $$
begin
 if not work_time(new.original_due_at) then raise exception 'Choose a deadline from 08:00 to 20:00 MYT.'; end if;
 return new;
end $$;
create trigger task_hours before insert or update of original_due_at on tasks
 for each row execute function check_task_time();

alter table faults add column request_key uuid unique;
create or replace function intake(actor staff,d jsonb) returns jsonb language plpgsql as $$
declare tid text; target timestamptz:=(d->>'target')::timestamptz; request_id uuid:=(d->>'request')::uuid;
begin
 if not exists(select from assets where id=d->>'asset' and lab=actor.lab)
    or target is null or not isfinite(target)
    or coalesce(d->>'category','') not in ('Power failure','Mechanical fault','Signal issue','Control logic fault','Communication fault','Other')
    then raise exception 'Choose a valid fault category, asset and deadline.'; end if;
 tid:='T-'||nextval('task_seq');
 insert into faults(id,asset,category,priority,target_at,request_key)
 values(tid,d->>'asset',d->>'category',d->>'priority',target,request_id)
 on conflict(request_key) do nothing;
 if not found then
   select id into tid from faults where request_key=request_id and asset=d->>'asset' and
     category=d->>'category' and priority=d->>'priority' and target_at=target;
   if not found then raise exception 'Ticket request already used.'; end if;
 else
   insert into tasks(id,asset,kind,fault_id,original_due_at,hold)
     values(tid,d->>'asset','Repair',tid,target,true);
   perform refresh_holds(d->>'asset');
 end if;
 return jsonb_build_object('id',tid);
end $$;

-- Keep a recipient-specific record even after a transfer removes access to the order.
create table work_updates(
 id bigint generated always as identity primary key, recipient text not null references staff,
 order_id text not null, subject text not null, asset text not null, title text not null,
 created_at timestamptz not null default clock_timestamp()
);
create index work_updates_by_person on work_updates(recipient,id desc);
alter table work_updates enable row level security;
revoke all on work_updates from public,anon,authenticated;

create function log_work_change() returns trigger language plpgsql as $$
declare job tasks; item text; label text; title_text text;
begin
 select * into strict job from tasks where id=new.task_id;
 item:=coalesce(job.plan_id,job.id);
 label:=case when job.plan_id is null then 'Task' else 'Plan' end;
 if tg_op='INSERT' then
   title_text:=case when job.plan_id is null then 'New work order' else 'Plan assigned' end;
 elsif new.ended_at is not null then
   if not new.cancelled then return new; end if;
   title_text:=label||' deleted';
 elsif old.technician<>new.technician then
   insert into work_updates(recipient,order_id,subject,asset,title)
     values(old.technician,old.id,item,job.asset,label||' reassigned away');
   title_text:=label||' reassigned to you';
 else
   title_text:=label||' updated';
 end if;
 if tg_op='UPDATE' and (old.technician<>new.technician or old.due_at<>new.due_at) then
   update notices set status='Resolved' where task_id=job.id and recipient=old.technician and status='Visible';
 end if;
 insert into work_updates(recipient,order_id,subject,asset,title)
   values(new.technician,new.id,item,job.asset,title_text);
 return new;
end $$;
create trigger assignment_updates after insert or update on assignments for each row execute function log_work_change();

create function log_review_change() returns trigger language plpgsql as $$
begin
 insert into work_updates(recipient,order_id,subject,asset,title)
 select w.technician,w.id,coalesce(t.plan_id,t.id),t.asset,
    case new.kind when 'Received' then 'Pending verification' when 'Passed' then 'Verification passed' else 'Verification failed' end
 from assignments w join tasks t on t.id=w.task_id where w.id=new.order_id;
 return new;
end $$;
create trigger review_updates after insert on review_events for each row execute function log_review_change();
revoke all on function work_time(timestamptz),check_task_time(),log_work_change(),log_review_change() from public,anon,authenticated;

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
 if not work_time(start_time) or not work_time(end_time) or not work_time(deadline)
    or (start_time at time zone 'Asia/Kuala_Lumpur')::date<>(end_time at time zone 'Asia/Kuala_Lumpur')::date
    then raise exception 'Book within one day, 08:00–20:00 MYT.'; end if;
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
create or replace function manage_task(actor staff, data jsonb, operation text) returns jsonb language plpgsql as $$
declare
 job tasks; booking assignments; due timestamptz; equipment text:=data->>'asset';
 service text:=data->>'kind'; importance text:=data->>'priority';
begin
 if actor.role is distinct from 'manager' then raise exception 'Action not permitted.' using errcode='42501'; end if;
 -- Match review's lock order. The task version also catches a concurrent first booking.
 select w.* into booking from assignments w join tasks t on t.id=w.task_id join assets a on a.id=t.asset
 where t.id=data->>'id' and w.ended_at is null and a.lab=actor.lab for update of w;
 select t.* into job from tasks t join assets a on a.id=t.asset
 where t.id=data->>'id' and a.lab=actor.lab and t.deleted_at is null
   and t.plan_id is null and t.original_plan_id is null for update of t;
 if not found then raise exception 'Task unavailable. Refresh Tasks.'; end if;
 if job.version::text is distinct from data->>'version' then raise exception 'Task changed. Reopen it before saving.'; end if;
 if operation='delete_task' then
   update assignments set cancelled=true,ended_at=clock_timestamp() where id=booking.id;
   update tasks set deleted_at=clock_timestamp(),hold=false,version=version+1 where id=job.id;
   update notices set status='Resolved' where task_id=job.id and status='Visible';
 elsif operation='update_task' then
   if job.state in ('Completed','Pending verification') then raise exception 'This task is read-only after submission.'; end if;
   if not exists(select from assets where id=equipment and lab=actor.lab) then raise exception 'Unknown asset.'; end if;
   if not exists(select from alert_policies where kind=service) then raise exception 'Unknown service category.'; end if;
   if (job.fault_id is not null or job.state<>'Queued') and (equipment<>job.asset or service<>job.kind)
     then raise exception 'Keep the original equipment and service for this fault or booking.'; end if;
   if importance is null or importance not in ('Normal','High','Urgent') or length(data->>'instructions')>300
     then raise exception 'Check priority and instructions.'; end if;
   due:=(data->>'due')::timestamptz;
   if due is null or (due<>job.original_due_at and (due<=now() or due>current_date+3651))
     then raise exception 'Choose a future deadline within ten years.'; end if;
   if booking.id is not null then
     if data ? 'technician' and not exists(
       select from staff where id=data->>'technician' and lab=actor.lab and active and role='technician' for no key update
     ) then raise exception 'Choose an active technician.'; end if;
     if due<>job.original_due_at and due<booking.end_at then
       raise exception 'The deadline cannot be earlier than the end of the booking.'; end if;
     if data->>'technician' is distinct from booking.technician and data ? 'technician'
        or due<>job.original_due_at or importance is distinct from coalesce(job.manual_priority,
          (select priority from faults where id=job.fault_id),'Normal')
        or nullif(trim(data->>'instructions'),'') is distinct from job.instructions then
       update assignments set technician=coalesce(data->>'technician',technician),
         assigned_by=case when data->>'technician'<>technician then actor.id else assigned_by end,
         due_at=case when due<>job.original_due_at then due else due_at end where id=booking.id;
     end if;
   elsif data ? 'technician' then
     raise exception 'Use Assign to choose a booking time.';
   end if;
   update tasks set asset=equipment,kind=service,manual_priority=importance,original_due_at=due,
     instructions=nullif(trim(data->>'instructions'),''),hold=service='Repair',version=version+1 where id=job.id;
   if equipment<>job.asset then perform refresh_holds(equipment); end if;
 else raise exception 'Unknown task action.';
 end if;
 perform refresh_holds(job.asset);
 return jsonb_build_object('id',job.id);
exception when exclusion_violation then raise exception 'Slot unavailable. Choose another technician.';
end $$;
create or replace function f3_demo.dashboard(actor staff) returns jsonb language sql stable as $$
 with visible as (
  select t.*, a.holds,a.name asset_name,coalesce(t.manual_priority,f.priority,'Normal') priority,f.category
  from tasks t join assets a on a.id=t.asset left join faults f on f.id=t.fault_id
  where a.lab=actor.lab and (t.deleted_at is null or t.plan_id is not null or actor.role='technician') and (actor.role<>'technician' or exists(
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
  'updates',array(select to_jsonb(u)-'recipient' from work_updates u
    where u.recipient=actor.id and actor.role='technician' order by u.id desc limit 100),
  'notices',array(select to_jsonb(n) from notices n where n.recipient=actor.id and status='Visible' order by visible_at desc),
  'assets',array(select to_jsonb(a) from assets a where a.lab=actor.lab and actor.role<>'technician' order by id),
  'people',array(select to_jsonb(s)-'uid' from staff s where s.lab=actor.lab and actor.role='manager' and s.role='technician' and active order by s.name),
  'plans',array(select to_jsonb(p) from service_plans p join assets a on a.id=p.asset where a.lab=actor.lab and actor.role='manager' order by p.approved_at desc),
  'drafts',array(select to_jsonb(d) from drafts d where d.author=actor.id and actor.role='manager' order by d.updated_at desc),
  'policies',array(select to_jsonb(ap) from alert_policies ap where actor.role='manager' order by kind)
 )
$$;

commit;
