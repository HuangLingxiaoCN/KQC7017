-- Keep private and demonstration labs isolated. Both use the same plan rules.

set search_path=f3,extensions,public;
alter table service_plans add column deleted_at timestamptz, add column saved_end date;

create or replace function f3.plan_batch(actor staff, data jsonb, approve boolean) returns jsonb language plpgsql as $$
declare
 p jsonb; row_no int:=1; result jsonb:='[]'; seen text[]:='{}'; a assets; rules alert_policies;
 previous service_plans; due date; months_count int; lead_days int; saved text; key text; last_task date;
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
   -- Serialize with the scheduled task release before checking existing deadlines.
   if approve then
     perform 1 from service_plans where asset=a.id and kind=rules.kind for update;
   end if;
   select * into previous from service_plans where asset=a.id and kind=rules.kind and active_to is null;
   if p->>'replaces' is not null then
     if previous.id is distinct from p->>'replaces' then
       raise exception 'Plan changed. Reload before revising.';
     end if;
     if due < greatest(previous.anchor,current_date) then
       raise exception 'For %, choose a first due date on or after %.',previous.id,greatest(previous.anchor,current_date);
     end if;
   elsif previous.id is not null then
     raise exception 'Plan dates overlap. Revise the existing plan % instead.',previous.id;
   elsif exists(select from service_plans where asset=a.id and kind=rules.kind and
                daterange(anchor,active_to,'[)') && daterange(due,null,'[)')) then
     raise exception 'The date overlaps a previous schedule. Choose a later date.';
   end if;
   select max(original_due_at::date) into last_task from tasks
    where asset=a.id and kind=rules.kind and plan_id is not null;
   if last_task>=due then
     raise exception 'A task already exists for %. Choose a first due date after %.',last_task,last_task;
   end if;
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
exception when others then
 if row_no>1 and (data->>'source'='csv' or jsonb_array_length(data->'rows')>1) then
   raise exception 'Row % · %',row_no,sqlerrm;
 end if;
 raise;
end $$;

-- An empty [anchor,anchor) interval stops tick() without removing any task or plan.
create function f3.change_schedule(actor staff, plan_key text, restoring boolean) returns jsonb language plpgsql as $$
declare target service_plans;
begin
 if actor.role is distinct from 'manager' then raise exception 'Action not permitted.'; end if;
 perform 1 from labs where id=actor.lab for update;
 select p.* into target from service_plans p join assets a on a.id=p.asset
   where p.id=plan_key and a.lab=actor.lab for update of p;
 if not found or (target.deleted_at is not null) <> restoring then
   raise exception 'Schedule unavailable. Refresh the plan list.';
 end if;
 if restoring then
   if exists(select from service_plans where asset=target.asset and kind=target.kind
     and id<>target.id and deleted_at is null and
     daterange(anchor,active_to,'[)') && daterange(target.anchor,target.saved_end,'[)')) then
     raise exception 'Cannot restore %. Another schedule covers this period.',plan_key;
   end if;
   if exists(select from tasks where asset=target.asset and kind=target.kind and plan_id<>target.id
     and original_due_at::date>=target.next_due and (target.saved_end is null or original_due_at::date<target.saved_end)) then
     raise exception 'Cannot restore %. Another plan already released tasks for this period.',plan_key;
   end if;
   update service_plans set active_to=saved_end,saved_end=null,deleted_at=null where id=plan_key;
 else
   update service_plans set saved_end=active_to,active_to=anchor,deleted_at=now() where id=plan_key;
 end if;
 return jsonb_build_object('id',plan_key);
end $$;
revoke all on function f3.change_schedule(staff,text,boolean) from public,anon,authenticated;

create or replace function public.f3_api(action text, payload jsonb default '{}') returns jsonb
 language plpgsql security definer set search_path=pg_catalog,f3,pg_temp set timezone='Asia/Kuala_Lumpur' as $$
declare actor staff; result jsonb; draft_key uuid;
begin
 select * into actor from staff where uid=auth.uid() and active;
 if not found then raise exception 'No active lab membership.' using errcode='42501'; end if;
 if action='dashboard' then return dashboard(actor); end if;
 if octet_length(payload::text)>80000 then raise exception 'Request too large.'; end if;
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
    when 'delete_plan','restore_plan' then
      result:=change_schedule(actor,payload->>'id',action='restore_plan');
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
reset search_path;

set search_path=f3_demo,extensions,public;
alter table service_plans add column deleted_at timestamptz, add column saved_end date;

create or replace function f3_demo.plan_batch(actor staff, data jsonb, approve boolean) returns jsonb language plpgsql as $$
declare
 p jsonb; row_no int:=1; result jsonb:='[]'; seen text[]:='{}'; a assets; rules alert_policies;
 previous service_plans; due date; months_count int; lead_days int; saved text; key text; last_task date;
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
   -- Serialize with the scheduled task release before checking existing deadlines.
   if approve then
     perform 1 from service_plans where asset=a.id and kind=rules.kind for update;
   end if;
   select * into previous from service_plans where asset=a.id and kind=rules.kind and active_to is null;
   if p->>'replaces' is not null then
     if previous.id is distinct from p->>'replaces' then
       raise exception 'Plan changed. Reload before revising.';
     end if;
     if due < greatest(previous.anchor,current_date) then
       raise exception 'For %, choose a first due date on or after %.',previous.id,greatest(previous.anchor,current_date);
     end if;
   elsif previous.id is not null then
     raise exception 'Plan dates overlap. Revise the existing plan % instead.',previous.id;
   elsif exists(select from service_plans where asset=a.id and kind=rules.kind and
                daterange(anchor,active_to,'[)') && daterange(due,null,'[)')) then
     raise exception 'The date overlaps a previous schedule. Choose a later date.';
   end if;
   select max(original_due_at::date) into last_task from tasks
    where asset=a.id and kind=rules.kind and plan_id is not null;
   if last_task>=due then
     raise exception 'A task already exists for %. Choose a first due date after %.',last_task,last_task;
   end if;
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
exception when others then
 if row_no>1 and (data->>'source'='csv' or jsonb_array_length(data->'rows')>1) then
   raise exception 'Row % · %',row_no,sqlerrm;
 end if;
 raise;
end $$;

-- An empty [anchor,anchor) interval stops tick() without removing any task or plan.
create function f3_demo.change_schedule(actor staff, plan_key text, restoring boolean) returns jsonb language plpgsql as $$
declare target service_plans;
begin
 if actor.role is distinct from 'manager' then raise exception 'Action not permitted.'; end if;
 perform 1 from labs where id=actor.lab for update;
 select p.* into target from service_plans p join assets a on a.id=p.asset
   where p.id=plan_key and a.lab=actor.lab for update of p;
 if not found or (target.deleted_at is not null) <> restoring then
   raise exception 'Schedule unavailable. Refresh the plan list.';
 end if;
 if restoring then
   if exists(select from service_plans where asset=target.asset and kind=target.kind
     and id<>target.id and deleted_at is null and
     daterange(anchor,active_to,'[)') && daterange(target.anchor,target.saved_end,'[)')) then
     raise exception 'Cannot restore %. Another schedule covers this period.',plan_key;
   end if;
   if exists(select from tasks where asset=target.asset and kind=target.kind and plan_id<>target.id
     and original_due_at::date>=target.next_due and (target.saved_end is null or original_due_at::date<target.saved_end)) then
     raise exception 'Cannot restore %. Another plan already released tasks for this period.',plan_key;
   end if;
   update service_plans set active_to=saved_end,saved_end=null,deleted_at=null where id=plan_key;
 else
   update service_plans set saved_end=active_to,active_to=anchor,deleted_at=now() where id=plan_key;
 end if;
 return jsonb_build_object('id',plan_key);
end $$;
revoke all on function f3_demo.change_schedule(staff,text,boolean) from public,anon,authenticated;

create or replace function public.f3_demo_api(persona text, action text, payload jsonb default '{}') returns jsonb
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
    when 'delete_plan','restore_plan' then
      result:=change_schedule(actor,payload->>'id',action='restore_plan');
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
reset search_path;
