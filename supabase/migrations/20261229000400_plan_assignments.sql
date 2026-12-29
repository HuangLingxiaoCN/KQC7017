-- Scheduled maintenance is assigned by deadline. Only one-off bookings reserve a slot.
begin;
set local search_path=f3_demo,extensions,pg_catalog,pg_temp;
set local timezone='Asia/Kuala_Lumpur';
do $$
declare old_constraint name;
begin
 select conname into strict old_constraint from pg_constraint where conrelid='assignments'::regclass and contype='x';
 execute format('alter table assignments drop constraint %I',old_constraint);
end $$;
alter table assignments
 alter column start_at drop not null, alter column end_at drop not null,
 add column cancelled boolean not null default false,
 add constraint paired_times check ((start_at is null)=(end_at is null)),
 add constraint technician_slots exclude using gist(technician with =,tstzrange(start_at,end_at,'[)') with &&)
   where (ended_at is null and start_at is not null);

create or replace function f3_demo.tick() returns void language plpgsql security definer
 set search_path=pg_catalog,f3_demo,pg_temp set timezone='Asia/Kuala_Lumpur' as $$
declare a assets; l labs; dirty boolean;
begin
 if not pg_try_advisory_xact_lock(701708) then return; end if;
 delete from booking_previews where expires<now();
 for l in select * from labs loop
   dirty:=false;
   for a in select * from assets where lab=l.id and calibration_valid_to<current_date and not ('Calibration overdue'=any(holds)) loop
     perform refresh_holds(a.id);dirty:=true;
   end loop;
   insert into notices(task_id,recipient,kind,window_key,due_at)
    select t.id,s.id,case when s.role='manager' then 'Escalation' else 'Reminder' end,
     coalesce(w.id,t.id),coalesce(w.due_at,t.original_due_at)
    from tasks t join assets e on e.id=t.asset join alert_policies ap on ap.kind=t.kind
    left join assignments w on w.task_id=t.id and w.ended_at is null
    join staff s on s.lab=e.lab and s.active
    where e.lab=l.id and t.deleted_at is null and t.completed_at is null and
    ((s.id=w.technician and now()>=w.due_at-ap.reminder_lead) or
     (s.role='manager' and now()>=coalesce(w.due_at,t.original_due_at)+ap.escalate_after))
    on conflict do nothing;
   if found or dirty then perform signal(l.id); end if;
 end loop;
end $$;

alter table service_plans drop column lead;
update drafts set proposal=proposal-'lead' where proposal ? 'lead';

-- Serialize all changes to a schedule on its plan row. Reuse the open cycle on
-- revision. A completed cycle and its evidence are never overwritten.
create function assign_cycle(p service_plans) returns void language plpgsql as $$
declare job tasks; n text; due timestamptz:=p.next_due+time '17:00';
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
    start_at=null,end_at=null,due_at=due where task_id=job.id and ended_at is null;
 if not found then
   n:=nextval('order_seq')::text;
   insert into assignments(id,task_id,technician,assigned_by,due_at)
    values('WO-'||lpad(n,greatest(3,length(n)),'0'),job.id,p.owner_id,p.approved_by,due);
 end if;
end $$;

-- Older releases left unassigned visits queued after a plan was removed.
-- Keep the visit for History and restore, but exclude it from active work.
update tasks t set deleted_at=p.deleted_at
 from service_plans p where p.id=t.plan_id and p.deleted_at is not null
 and t.state='Queued' and t.completed_at is null
 and not exists(select from assignments w where w.task_id=t.id);

-- A legacy revision could release both its old date and its new anchor.
-- Retain the superseded, never-issued row under its original plan number.
-- It must not be reused as the next cycle after a successful review.
update tasks t set original_plan_id=p.id,plan_id=null,deleted_at=now()
 from service_plans p where p.id=t.plan_id and p.deleted_at is null
 and t.state='Queued' and t.completed_at is null and t.original_due_at::date<p.anchor
 and not exists(select from assignments w where w.task_id=t.id)
 and exists(select from tasks newer where newer.plan_id=p.id
   and newer.completed_at is null and newer.original_due_at::date=p.anchor);
update notices n set status='Resolved' from tasks t
 where t.id=n.task_id and t.deleted_at is not null and n.status='Visible';

-- Align the existing demo records with the earliest unfinished cycle.
do $$
declare p service_plans; pending date;
begin
 for p in select * from service_plans where deleted_at is null for update loop
   select min(original_due_at)::date into pending from tasks where plan_id=p.id and completed_at is null;
   if pending is not null then
     update service_plans set next_due=pending,
       occurrence=greatest(0,((extract(year from pending)-extract(year from anchor))*12+
        extract(month from pending)-extract(month from anchor))::int/months)
       where id=p.id returning * into p;
   end if;
   perform assign_cycle(p);
 end loop;
end $$;

create or replace function plan_batch(actor staff,data jsonb,approve boolean) returns jsonb language plpgsql as $$
declare
 r jsonb; a assets; tech staff; previous service_plans; saved service_plans; due date; interval_months int;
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
   if approve then
     if previous.id is null then
       insert into service_plans(asset,kind,owner_id,approved_by,anchor,months,next_due)
         values(a.id,r->>'kind',tech.id,actor.id,due,interval_months,due) returning * into saved;
     else
       update service_plans set asset=a.id,kind=r->>'kind',owner_id=tech.id,approved_by=actor.id,approved_at=now(),
         anchor=case when due=next_due and months=interval_months then anchor else due end,
         occurrence=case when due=next_due and months=interval_months then occurrence else 0 end,
         months=interval_months,next_due=due,revision=revision+1 where id=previous.id returning * into saved;
     end if;
     perform assign_cycle(saved);
   end if;
   result:=result||jsonb_build_object('id',saved.id,'asset',a.id,'kind',r->>'kind','type',a.asset_type,'due',due,'technician',tech.name);
 end loop;
 if approve then delete from drafts where author=actor.id and id=(data->>'draft')::uuid; end if;
 return result;
exception when others then
 if row_no>1 and (data->>'source'='csv' or jsonb_array_length(data->'rows')>1) then
   raise exception 'Row % · %',row_no,sqlerrm;
 end if;
 raise;
end $$;

create or replace function manage_plan(actor staff,payload jsonb,operation text) returns jsonb language plpgsql as $$
declare target service_plans;
begin
 if actor.role is distinct from 'manager' then raise exception 'Action not permitted.'; end if;
 perform 1 from labs where id=actor.lab for update;
 select p.* into target from service_plans p join assets a on a.id=p.asset
  where p.id=payload->>'id' and a.lab=actor.lab for update of p;
 if not found then raise exception 'Plan unavailable. Refresh the plan list.'; end if;
 if target.revision::text is distinct from payload->>'revision' then raise exception 'Plan changed. Refresh the plan list.'; end if;
 if operation='delete_plan' and target.deleted_at is null then
   update service_plans set active_to=anchor,deleted_at=now(),revision=revision+1 where id=target.id;
   update assignments w set ended_at=clock_timestamp(),cancelled=true from tasks t
     where w.task_id=t.id and t.plan_id=target.id and w.ended_at is null;
   update tasks set deleted_at=now(),state='Queued',version=version+1 where plan_id=target.id and completed_at is null;
   update notices n set status='Resolved' from tasks t where t.plan_id=target.id and t.id=n.task_id and n.status='Visible';
 elsif operation='restore_plan' and target.deleted_at is not null then
   if exists(select from service_plans where asset=target.asset and kind=target.kind and deleted_at is null)
     then raise exception 'Another schedule is active for this asset and service.'; end if;
   update service_plans set active_to=null,saved_end=null,deleted_at=null,revision=revision+1 where id=target.id returning * into target;
   perform assign_cycle(target);
 elsif operation='purge_plan' and target.deleted_at is not null then
   update tasks set original_plan_id=plan_id,plan_id=null where plan_id=target.id;
   delete from service_plans where id=target.id;
 else raise exception 'Only deleted plans can be restored or permanently deleted. Refresh the plan list.';
 end if;
 return jsonb_build_object('id',target.id);
end $$;

-- A failed check retries the same cycle. Only a pass advances the calendar.
create function review_work(actor staff,payload jsonb) returns jsonb language plpgsql as $$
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
   perform assign_cycle(p);
 end if;
 return result;
end $$;
revoke all on function assign_cycle(service_plans),review_work(staff,jsonb) from public,anon,authenticated;
commit;
