-- The public RPC below fixes search_path and the Kuala Lumpur business clock.
set search_path=f3,extensions,public;

create function f3.plan_batch(actor staff, data jsonb, approve boolean) returns jsonb language plpgsql as $$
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

create function f3.book(actor staff, data jsonb, confirm_booking boolean) returns jsonb language plpgsql as $$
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
 select * into s from staff where id=data->>'technician' and lab=actor.lab and active and role='technician' for share;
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
 update tasks set version=version+1,state='Assigned' where id=t.id;
 return jsonb_build_object('id',wo);
exception when exclusion_violation then raise exception 'Slot unavailable. Choose another time.';
end $$;
reset search_path;
