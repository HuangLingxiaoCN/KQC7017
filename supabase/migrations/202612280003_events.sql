set search_path=f3,extensions,public;

-- F1 test adapter. Compute the remaining restrictions from ALL open tasks.
create function f3.refresh_holds(asset_key text) returns void language plpgsql as $$
begin
 perform 1 from assets where id=asset_key for update;
 update assets a set holds=array(
    select distinct reason from (
     select 'Calibration overdue' reason where a.calibration_valid_to < current_date
     union all select kind||' hold' from tasks where asset=a.id and hold and completed_at is null
    ) h order by reason
 ) where id=asset_key;
end $$;

create function f3.intake(actor staff,d jsonb) returns jsonb language plpgsql as $$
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

create function f3.review(actor staff,d jsonb) returns jsonb language plpgsql as $$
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

create function f3.tick() returns void language plpgsql security definer
 set search_path=pg_catalog,f3,pg_temp set timezone='Asia/Kuala_Lumpur' as $$
declare p service_plans; a assets; l labs; dirty boolean; released int;
begin
 if not pg_try_advisory_xact_lock(701703) then return; end if;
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
revoke execute on function f3.tick() from public,anon,authenticated;
reset search_path;
