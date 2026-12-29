-- Local Labwork uses the isolated demo schema via f3_session_api.
begin;
set local search_path=f3_demo,pg_catalog,pg_temp;
alter table tasks drop constraint task_source,
  add column deleted_at timestamptz,
  add column created_by text references staff,
  add column instructions text check(length(instructions)<=300),
  add column manual_priority text check(manual_priority in ('Normal','High','Urgent')),
  add constraint task_source check(num_nonnulls(plan_id,original_plan_id,fault_id,created_by)=1);

do $migration$
declare body text;
begin
 -- Ignore deleted jobs when booking and generating reminders.
 body:=pg_get_functiondef('book(staff,jsonb,boolean)'::regprocedure);
 if position('or t.state not in' in body)=0 then raise exception 'Unexpected booking function'; end if;
 execute replace(body,'or t.state not in','or t.plan_id is not null or t.original_plan_id is not null or t.deleted_at is not null or t.state not in');
end $migration$;

create function create_task(actor staff, data jsonb) returns jsonb language plpgsql as $$
declare due timestamptz; tid text; priority text:=coalesce(data->>'priority','Normal');
begin
 if actor.role is distinct from 'manager' then raise exception 'Action not permitted.' using errcode='42501'; end if;
 if not exists(select from assets where id=data->>'asset' and lab=actor.lab) then raise exception 'Unknown asset.'; end if;
 if not exists(select from alert_policies where kind=data->>'kind') then raise exception 'Unknown service category.'; end if;
 if priority not in ('Normal','High','Urgent') or length(data->>'instructions')>300 then raise exception 'Check priority and instructions.'; end if;
 due:=(data->>'due')::timestamptz;
 if due is null or due<=now() or due>current_date+3651 then raise exception 'Choose a future deadline within ten years.'; end if;
 perform 1 from labs where id=actor.lab for update;
 if (select count(*) from tasks t join assets a on a.id=t.asset where a.lab=actor.lab and t.created_by is not null and t.deleted_at is null)>=500 then
   raise exception 'Demo capacity reached.';
 end if;
 insert into tasks(asset,kind,original_due_at,created_by,manual_priority,instructions,hold)
 values(data->>'asset',data->>'kind',due,actor.id,priority,nullif(trim(data->>'instructions'),''),data->>'kind'='Repair')
 returning id into tid;
 if data->>'kind'='Repair' then perform refresh_holds(data->>'asset'); end if;
 return jsonb_build_object('id',tid);
end $$;
revoke all on function create_task(staff,jsonb) from public,anon,authenticated;

create function manage_task(actor staff, data jsonb, operation text) returns jsonb language plpgsql as $$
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
   update assignments set ended_at=clock_timestamp() where id=booking.id;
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
   if due<>job.original_due_at and booking.id is not null then
     if due<booking.end_at then raise exception 'The deadline cannot be earlier than the end of the booking.'; end if;
     update assignments set due_at=due where id=booking.id;
   end if;
   update tasks set asset=equipment,kind=service,manual_priority=importance,original_due_at=due,
     instructions=nullif(trim(data->>'instructions'),''),hold=service='Repair',version=version+1 where id=job.id;
   if equipment<>job.asset then perform refresh_holds(equipment); end if;
 else raise exception 'Unknown task action.';
 end if;
 perform refresh_holds(job.asset);
 return jsonb_build_object('id',job.id);
end $$;
revoke all on function manage_task(staff,jsonb,text) from public,anon,authenticated;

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
  'notices',array(select to_jsonb(n) from notices n where n.recipient=actor.id and status='Visible' order by visible_at desc),
  'assets',array(select to_jsonb(a) from assets a where a.lab=actor.lab and actor.role<>'technician' order by id),
  'people',array(select to_jsonb(s)-'uid' from staff s where s.lab=actor.lab and actor.role='manager' and s.role='technician' and active order by s.name),
  'plans',array(select to_jsonb(p) from service_plans p join assets a on a.id=p.asset where a.lab=actor.lab and actor.role='manager' order by p.approved_at desc),
  'drafts',array(select to_jsonb(d) from drafts d where d.author=actor.id and actor.role='manager' order by d.updated_at desc),
  'policies',array(select to_jsonb(ap) from alert_policies ap where actor.role='manager' order by kind)
 )
$$;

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
      or (action='approve' and (select count(*) from service_plans) +
          (select count(*) from jsonb_array_elements(payload->'rows') r where r->>'replaces' is null)>200)
      or (action='save_draft' and payload->>'id' is null and (select count(*) from drafts)>=100)
      or (action='preview_booking' and (select count(*) from booking_previews)>=200)
     then raise exception 'Demo capacity reached.'; end if;
 end if;
 if actor.role='manager' then
   case action
    when 'update_task','delete_task' then result:=manage_task(actor,payload,action);
    when 'create_task' then result:=create_task(actor,payload);
    when 'save_draft' then
      if jsonb_typeof(payload->'proposal') is distinct from 'object' then raise exception 'Invalid draft.'; end if;
      if payload->>'id' is null then
        insert into drafts(author,proposal) values(actor.id,payload->'proposal') returning id into draft_key;
      else
        update drafts set proposal=payload->'proposal',updated_at=now() where id=(payload->>'id')::uuid and author=actor.id returning id into draft_key;
        if not found then raise exception 'Draft unavailable.'; end if;
      end if;
      result:=jsonb_build_object('id',draft_key);
    when 'delete_plan','restore_plan','purge_plan' then
      result:=manage_plan(actor,payload,action);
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
 elsif actor.role='integration' and action='review' then result:=review_work(actor,payload);
 else raise exception 'Action not permitted.' using errcode='42501';
 end if;
 perform signal(actor.lab);
 return result;
end $$;
commit;
