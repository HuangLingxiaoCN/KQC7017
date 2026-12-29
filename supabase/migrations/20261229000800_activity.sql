-- Entries live in the same transaction as the change. Only authenticated
-- manager actions are attributed, including the operator of the Events view.
begin;
set local search_path=f3_demo,pg_catalog,pg_temp;
create table activity_log(
 id bigint generated always as identity primary key,
 lab text not null references labs,
 actor_id text not null references staff,
 actor_name text not null,
 happened_at timestamptz not null default clock_timestamp(),
 action text not null, record_id text not null, detail text not null
);
create index activity_by_lab on activity_log(lab,id desc);
alter table activity_log enable row level security;
revoke all on activity_log from public,anon,authenticated;

create function record_activity() returns trigger language plpgsql as $$
declare
 actor staff; label text; ref text; info text; tech text; previous text; job tasks;
begin
 select * into actor from staff where id=current_setting('labwork.operator',true) and role='manager';
 if not found then return null; end if;
 if tg_table_name='tasks' then
   if new.plan_id is not null or new.original_plan_id is not null then return null; end if;
   ref:=new.id;
   if tg_op='INSERT' then
     label:=case when new.fault_id is null then 'Task created' else 'F2 ticket received' end;
   elsif new.deleted_at is distinct from old.deleted_at then label:='Task deleted';
   elsif new.state is distinct from old.state then return null;
   else label:='Task updated'; end if;
   info:=concat_ws(' · ',new.asset,new.kind,new.manual_priority,'Due '||to_char(new.original_due_at,'YYYY-MM-DD HH24:MI'));
 elsif tg_table_name='service_plans' then
   if tg_op='DELETE' then
     label:='Plan purged'; ref:=old.id; info:=old.asset||' · '||old.kind;
   else
     ref:=new.id;
     if tg_op='INSERT' then label:='Plan approved';
     elsif new.deleted_at is distinct from old.deleted_at then
       label:=case when new.deleted_at is null then 'Plan restored' else 'Plan deleted' end;
     elsif new.needs_booking and not old.needs_booking then label:='Booking required';
     elsif new.occurrence>old.occurrence then label:='Plan advanced';
     elsif old.revision<>new.revision then label:='Plan revised';
     else return null; end if;
     info:=concat_ws(' · ',new.asset,new.kind,new.next_due::text,
       to_char(new.start_time,'HH24:MI')||'–'||to_char(new.end_time,'HH24:MI'),'Every '||new.months||' mo');
   end if;
 elsif tg_table_name='assignments' then
   ref:=new.id;
   select * into job from tasks where id=new.task_id;
   select name into tech from staff where id=new.technician;
   if tg_op='INSERT' then label:='Work assigned';
   elsif new.cancelled then label:='Booking cancelled';
   elsif new.ended_at is not null then return null;
   elsif new.technician<>old.technician then
     label:='Work reassigned';
     select name into previous from staff where id=old.technician;
     tech:=previous||' → '||tech;
   elsif (new.start_at,new.end_at,new.due_at) is distinct from (old.start_at,old.end_at,old.due_at) then
     label:='Booking updated';
   else return null; end if;
   info:=concat_ws(' · ',job.plan_id,new.task_id,job.asset,tech,
     to_char(new.start_at,'YYYY-MM-DD HH24:MI')||'–'||to_char(new.end_at,'HH24:MI'));
 elsif tg_table_name='review_events' then
   ref:=new.order_id; label:='F5 '||lower(new.kind);
   select t.* into job from tasks t join assignments w on w.task_id=t.id where w.id=ref;
   info:=concat_ws(' · ',job.plan_id,job.id,job.asset,job.kind);
 end if;
 insert into activity_log(lab,actor_id,actor_name,action,record_id,detail)
 values(actor.lab,actor.id,actor.name,label,ref,info);
 return null;
end $$;
revoke all on function record_activity() from public,anon,authenticated;
create trigger activity_task after insert or update on tasks for each row execute function record_activity();
create trigger activity_plan after insert or update or delete on service_plans for each row execute function record_activity();
create trigger activity_order after insert or update on assignments for each row execute function record_activity();
create trigger activity_review after insert on review_events for each row execute function record_activity();

create or replace function public.f3_session_api(session_key text,action text,payload jsonb default '{}',events_view boolean default false)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,f3_demo,extensions,pg_temp as $$
declare
 actor staff; fp bytea:=extensions.digest(session_key,'sha256'); result jsonb;
begin
 if action='sign_out' then
   delete from assessor_sessions where fingerprint=fp;
   return '{}'::jsonb;
 end if;
 select s.* into actor from assessor_sessions sess join staff s on sess.staff_id=s.id
 where sess.fingerprint=fp and sess.expires_at>clock_timestamp()
  and s.lab='EL' and s.active and s.role=sess.login_role for share of sess,s;
 if not found then raise exception 'Sign in required.' using errcode='28000'; end if;
 if action='activity' then
   if actor.role<>'manager' or events_view then raise exception 'Action not permitted.' using errcode='42501'; end if;
   return coalesce((select jsonb_agg(to_jsonb(l)-'lab' order by l.id desc)
     from activity_log l where l.lab=actor.lab),'[]'::jsonb);
 end if;
 perform set_config('labwork.operator',actor.id,true);
 if events_view then
   -- Managers can run the fictional integration desk only through its explicit view.
   if actor.role<>'manager' or action not in ('dashboard','fault','review') then
     raise exception 'Action not permitted.' using errcode='42501';
   end if;
   result:=public.f3_demo_api('FX',action,payload);
   if action='dashboard' then
     result:=result || jsonb_build_object('operator',actor.name);
   end if;
   return result;
 end if;
 return public.f3_demo_api(actor.id,action,payload);
end $$;
commit;
