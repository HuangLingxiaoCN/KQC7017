-- Keep one real reservation per open order, using the existing GiST
-- exclusion constraint for both maintenance and one-off work.
begin;
set local search_path=f3_demo,extensions,pg_catalog,pg_temp;
set local timezone='Asia/Kuala_Lumpur';

drop trigger preview_plan_slot on booking_previews;
drop trigger reserve_plan_slot on assignments;
drop function check_plan_slot();

alter table service_plans
 add column start_time time not null default '17:00',
 add column end_time time not null default '18:00',
 add column needs_booking boolean not null default false,
 add constraint plan_hours check (start_time>=time '08:00' and start_time<end_time and end_time<=time '20:00');

-- Preserve the implicit legacy hour. Do not silently move or cancel
-- overlapping legacy appointments. Resolve duplicates before upgrading.
do $$
declare collision record;
begin
 select a.id first_id,b.id second_id into collision from assignments a join assignments b
   on a.technician=b.technician and a.id<b.id
   where a.ended_at is null and b.ended_at is null
     and coalesce(a.start_at,a.due_at)<coalesce(b.end_at,b.due_at+interval '1 hour')
     and coalesce(b.start_at,b.due_at)<coalesce(a.end_at,a.due_at+interval '1 hour') limit 1;
 if found then raise exception 'Resolve overlapping orders % and % before migration.',collision.first_id,collision.second_id; end if;
end $$;
update tasks t set original_due_at=w.due_at+interval '1 hour',version=t.version+1
 from assignments w where w.task_id=t.id and w.ended_at is null and w.start_at is null;
-- Backfill only. Do not emit synthetic "Plan updated" notifications.
alter table assignments disable trigger assignment_updates;
update assignments set start_at=due_at,end_at=due_at+interval '1 hour',due_at=due_at+interval '1 hour'
 where ended_at is null and start_at is null;
alter table assignments enable trigger assignment_updates;
update notices n set due_at=w.due_at from assignments w join tasks t on t.id=w.task_id
 where n.task_id=t.id and n.status='Visible' and w.ended_at is null and t.plan_id is not null;
alter table assignments add constraint open_order_has_slot check(ended_at is not null or start_at is not null);

-- Only active one-off tasks can be booked via the task editor.
-- Deleted plan visits are queued for possible restore and stay unavailable.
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
 if not found or t.plan_id is not null or t.original_plan_id is not null or t.deleted_at is not null
    or t.state not in ('Queued','Rework required') or (confirm_booking and t.version<>b.version)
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

create or replace function assign_cycle(p service_plans) returns void language plpgsql as $$
declare job tasks; n text; starts timestamptz:=p.next_due+p.start_time; due timestamptz:=p.next_due+p.end_time;
begin
 if p.deleted_at is not null then return; end if;
 if not exists(select from staff s join assets a on a.lab=s.lab where a.id=p.asset
   and s.id=p.owner_id and s.active and s.role='technician') then raise exception 'Choose an active technician.'; end if;
 select * into job from tasks where plan_id=p.id and completed_at is null
   order by original_due_at limit 1 for update;
 if not found then
   insert into tasks(asset,kind,plan_id,original_due_at,state)
   values(p.asset,p.kind,p.id,due,'Assigned') returning * into job;
 else
   update tasks set asset=p.asset,kind=p.kind,original_due_at=due,deleted_at=null,
     state=case when state='Pending verification' then state else 'Assigned' end,version=version+1
     where id=job.id;
 end if;
 update assignments set technician=p.owner_id,assigned_by=p.approved_by,
    start_at=starts,end_at=due,due_at=due where task_id=job.id and ended_at is null;
 if not found then
   n:=nextval('order_seq')::text;
   insert into assignments(id,task_id,technician,assigned_by,start_at,end_at,due_at)
    values('WO-'||lpad(n,greatest(3,length(n)),'0'),job.id,p.owner_id,p.approved_by,starts,due,due);
 end if;
 if p.needs_booking then update service_plans set needs_booking=false where id=p.id; end if;
exception when exclusion_violation then
 raise exception 'Slot unavailable for % on % at % MYT. Choose another time or technician.',p.owner_id,p.next_due,to_char(p.start_time,'HH24:MI') using errcode='23P01';
end $$;

create or replace function plan_batch(actor staff,data jsonb,approve boolean) returns jsonb language plpgsql as $$
declare
 r jsonb; a assets; tech staff; previous service_plans; saved service_plans; due date; interval_months int;
 starts time; ends time; slot tstzrange; slots tstzrange[]:='{}'; owners text[]:='{}';
 seen text[]:='{}'; k text; result jsonb:='[]'; row_no int:=1;
begin
 if actor.role<>'manager' then raise exception 'Action not permitted.'; end if;
 if jsonb_typeof(data->'rows') is distinct from 'array' or jsonb_array_length(data->'rows') not between 1 and 100
   then raise exception 'Submit between 1 and 100 plans.'; end if;
 if approve then perform 1 from labs where id=actor.lab for update; end if;
 for r in select value from jsonb_array_elements(data->'rows') loop
   row_no:=row_no+1;
   select * into a from assets where id=r->>'asset' and lab=actor.lab;
   if not found then raise exception 'Unknown asset.'; end if;
   if not exists(select from alert_policies where kind=r->>'kind' and kind<>'Repair')
     then raise exception 'Unknown maintenance category.'; end if;
   select * into tech from staff where id=r->>'owner' and lab=actor.lab and active and role='technician';
   if not found then raise exception 'Choose an active technician.'; end if;
   if coalesce(r->>'anchor','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Enter a due date.'; end if;
   due:=(r->>'anchor')::date; interval_months:=(r->>'months')::int;
   if interval_months is null or interval_months not between 1 and 120 or due not between current_date-366 and current_date+3650
     then raise exception 'Check the date and interval.'; end if;
   if not (r ? 'start' or r ? 'end') then
     starts:='17:00'; ends:='18:00';
   else
     if coalesce(r->>'start','') !~ '^(0[89]|1[0-9]):[0-5][0-9]$'
       or coalesce(r->>'end','') !~ '^((0[89]|1[0-9]):[0-5][0-9]|20:00)$'
       or r->>'start'>=r->>'end' then raise exception 'Choose a start before the end within 08:00–20:00 MYT.'; end if;
     starts:=(r->>'start')::time; ends:=(r->>'end')::time;
   end if;
   k:=a.id||'/'||(r->>'kind');
   if k=any(seen) then raise exception 'Duplicate asset and category in this batch.'; end if;
   seen:=array_append(seen,k);
   select p.* into previous from service_plans p join assets x on x.id=p.asset
     where p.id=r->>'replaces' and x.lab=actor.lab and p.deleted_at is null for update of p;
   if r->>'replaces' is not null then
     if not found or previous.revision::text is distinct from r->>'revision'
       then raise exception 'Plan changed. Reload before revising.'; end if;
     if exists(select from tasks where plan_id=previous.id and state='Pending verification')
       then raise exception 'Wait for verification before changing this plan.'; end if;
     if exists(select from tasks where plan_id=previous.id and completed_at is not null and original_due_at::date>=due)
       then raise exception 'Choose a date after the last completed cycle.'; end if;
   end if;
   if exists(select from service_plans where asset=a.id and kind=r->>'kind' and deleted_at is null and id is distinct from previous.id)
     then raise exception 'Plan dates overlap. Revise the existing plan instead.'; end if;
   slot:=tstzrange(due+starts,due+ends,'[)');
   if exists(select from generate_subscripts(slots,1) i where owners[i]=tech.id and slots[i] && slot) then
     raise exception 'Slot unavailable. Another row already books % at this time.',tech.name;
   end if;
   slots:=array_append(slots,slot); owners:=array_append(owners,tech.id);
   if exists(select from assignments w join tasks t on t.id=w.task_id
      where w.technician=tech.id and w.ended_at is null
        and (previous.id is null or t.plan_id is distinct from previous.id)
        and tstzrange(w.start_at,w.end_at,'[)') && slot) then
     raise exception 'Slot unavailable. % already has a booking on % at this time.',tech.name,due;
   end if;
   if approve then
     if previous.id is null then
       insert into service_plans(asset,kind,owner_id,approved_by,anchor,months,next_due,start_time,end_time)
         values(a.id,r->>'kind',tech.id,actor.id,due,interval_months,due,starts,ends) returning * into saved;
     else
       update service_plans set asset=a.id,kind=r->>'kind',owner_id=tech.id,approved_by=actor.id,approved_at=now(),
         anchor=case when due=next_due and months=interval_months then anchor else due end,
         occurrence=case when due=next_due and months=interval_months then occurrence else 0 end,
         months=interval_months,next_due=due,start_time=starts,end_time=ends,revision=revision+1 where id=previous.id returning * into saved;
     end if;
     perform assign_cycle(saved);
   end if;
   result:=result||jsonb_build_object('id',saved.id,'asset',a.id,'kind',r->>'kind','type',a.asset_type,'due',due,'technician',tech.name,
     'start',to_char(starts,'HH24:MI'),'end',to_char(ends,'HH24:MI'));
 end loop;
 if approve then delete from drafts where author=actor.id and id=(data->>'draft')::uuid; end if;
 return result;
exception when others then
 if row_no>1 and (data->>'source'='csv' or jsonb_array_length(data->'rows')>1) then
   raise exception 'Row % · %',row_no,sqlerrm;
 end if;
 raise;
end $$;

create or replace function review_work(actor staff,payload jsonb) returns jsonb language plpgsql as $$
declare p service_plans; result jsonb;
begin
 select s.* into p from service_plans s join tasks t on t.plan_id=s.id
 join assignments w on w.task_id=t.id join assets a on a.id=s.asset
 where w.id=payload->>'order' and a.lab=actor.lab for update of s;
 result:=review(actor,payload);
 if p.id is not null and p.deleted_at is null and result->>'result' in ('Passed','Failed') then
   if result->>'result'='Passed' then
     update service_plans set occurrence=occurrence+1,revision=revision+1,
       next_due=(anchor+make_interval(months=>months*(occurrence+1)))::date
       where id=p.id returning * into p;
   end if;
   -- A future collision must not roll back completed work. The manager
   -- can revise the unbooked cycle without changing the original evidence.
   begin
     perform assign_cycle(p);
   exception when exclusion_violation then
     if result->>'result'<>'Passed' then raise; end if;
     update service_plans set needs_booking=true where id=p.id;
     result:=result||jsonb_build_object('needs_booking',p.id);
   end;
 end if;
 return result;
end $$;
commit;
