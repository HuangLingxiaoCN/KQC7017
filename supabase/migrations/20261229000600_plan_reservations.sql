begin;
set local search_path=f3_demo,pg_catalog,pg_temp;

-- A deadline-only cycle blocks the hour starting at due_at. Plans with a
-- shared deadline may coexist. Explicit bookings must avoid all of them.
-- Serialize on the technician, as book() does for ordinary reservations.
create function check_plan_slot() returns trigger language plpgsql as $$
declare
  tech text; starts timestamptz; ends timestamptz; is_cycle boolean:=false;
begin
  if tg_table_name='booking_previews' then
    tech:=new.proposal->>'technician';
    starts:=(new.proposal->>'start')::timestamptz;
    ends:=(new.proposal->>'end')::timestamptz;
  else
    if new.ended_at is not null then return new; end if;
    if tg_op='UPDATE' and old.ended_at is null and old.technician=new.technician
       and old.start_at is not distinct from new.start_at
       and old.end_at is not distinct from new.end_at
       and (new.start_at is not null or old.due_at=new.due_at) then return new; end if;
    tech:=new.technician;
    is_cycle:=new.start_at is null;
    starts:=coalesce(new.start_at,new.due_at);
    ends:=coalesce(new.end_at,new.due_at+interval '1 hour');
  end if;
  perform 1 from staff where id=tech for no key update;
  if exists (
    select from assignments w where w.technician=tech and w.ended_at is null
      and ((w.start_at is null) <> is_cycle)
      and coalesce(w.start_at,w.due_at)<ends
      and coalesce(w.end_at,w.due_at+interval '1 hour')>starts
  ) then
    if is_cycle then raise exception 'Slot unavailable. This technician has a booking during the plan hour on %. Choose another date or technician.',starts::date; end if;
    raise exception 'Slot unavailable. Scheduled maintenance overlaps this booking.';
  end if;
  return new;
end $$;
revoke all on function check_plan_slot() from public,anon,authenticated;
create trigger preview_plan_slot before insert on booking_previews
  for each row execute function check_plan_slot();
create trigger reserve_plan_slot before insert or update of technician,start_at,end_at,due_at,ended_at on assignments
  for each row execute function check_plan_slot();
commit;
