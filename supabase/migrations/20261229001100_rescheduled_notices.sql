begin;
set local search_path=f3_demo,pg_catalog,pg_temp;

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
   -- An edit can move a deadline outside its alert window without
   -- changing the task or work order ID. Retire the previous alert.
   update notices n set status='Resolved'
    from tasks t join assets e on e.id=t.asset
    left join assignments w on w.task_id=t.id and w.ended_at is null
    where e.lab=l.id and n.task_id=t.id and n.status='Visible'
      and n.kind in ('Reminder','Escalation')
      and (t.deleted_at is not null or t.completed_at is not null
        or n.due_at<>coalesce(w.due_at,t.original_due_at)
        or n.window_key<>coalesce(w.id,t.id)
        or (n.kind='Reminder' and n.recipient is distinct from w.technician));
   if found then dirty:=true; end if;
   insert into notices(task_id,recipient,kind,window_key,due_at)
    select t.id,s.id,case when s.role='manager' then 'Escalation' else 'Reminder' end,
     coalesce(w.id,t.id),coalesce(w.due_at,t.original_due_at)
    from tasks t join assets e on e.id=t.asset join alert_policies ap on ap.kind=t.kind
    left join assignments w on w.task_id=t.id and w.ended_at is null
    join staff s on s.lab=e.lab and s.active
    where e.lab=l.id and t.deleted_at is null and t.completed_at is null and
    ((s.id=w.technician and now()>=w.due_at-ap.reminder_lead) or
     (s.role='manager' and now()>=coalesce(w.due_at,t.original_due_at)+ap.escalate_after))
    -- Reactivate a resolved row only when the new deadline qualifies.
    -- No write or revision signal on subsequent unchanged ticks.
    on conflict (task_id,recipient,kind,window_key) do update
      set status='Visible',due_at=excluded.due_at,visible_at=now(),sent_at=now()
      where notices.status='Resolved' or notices.due_at<>excluded.due_at;
   if found or dirty then perform signal(l.id); end if;
 end loop;
end $$;

commit;
