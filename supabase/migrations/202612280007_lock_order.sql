-- FK checks take KEY SHARE on the asset. Avoid a conflicting lock upgrade.
set search_path=f3,extensions,public;
create or replace function f3.refresh_holds(asset_key text) returns void language plpgsql set search_path=pg_catalog,f3,pg_temp set timezone='Asia/Kuala_Lumpur' as $$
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
create or replace function f3.book(actor staff, data jsonb, confirm_booking boolean) returns jsonb language plpgsql as $$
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
reset search_path;
