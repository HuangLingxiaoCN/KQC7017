begin;
set local search_path=f3_demo,pg_catalog,pg_temp;

create or replace function public.f3_demo_api(persona text, action text, payload jsonb default '{}') returns jsonb
 language plpgsql security definer set search_path=pg_catalog,f3_demo,pg_temp set timezone='Asia/Kuala_Lumpur' as $$
declare actor staff; result jsonb; draft_key uuid; draft_stamp timestamptz;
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
   -- Lock the saved version until the write (including approval) commits.
   if action in ('save_draft','delete_draft') then
     draft_key:=(payload->>'id')::uuid;
   elsif action in ('preview_plan','approve') then
     draft_key:=(payload->>'draft')::uuid;
   end if;
   if draft_key is not null then
     select updated_at into draft_stamp from drafts where id=draft_key and author=actor.id for update;
     if not found then raise exception 'Draft unavailable.'; end if;
     if draft_stamp is distinct from (payload->>'draft_updated_at')::timestamptz then
       raise exception 'Draft changed in another tab. Reopen it to see the latest version.';
     end if;
   end if;
   case action
    when 'update_task','delete_task' then result:=manage_task(actor,payload,action);
    when 'create_task' then result:=create_task(actor,payload);
    when 'save_draft' then
      if jsonb_typeof(payload->'proposal') is distinct from 'object' then raise exception 'Invalid draft.'; end if;
      if payload->>'id' is null then
        insert into drafts(author,proposal) values(actor.id,payload->'proposal') returning id,updated_at into draft_key,draft_stamp;
      else
        update drafts set proposal=payload->'proposal',updated_at=greatest(clock_timestamp(),draft_stamp+interval '1 microsecond')
          where id=draft_key and author=actor.id returning id,updated_at into draft_key,draft_stamp;
        if not found then raise exception 'Draft unavailable.'; end if;
      end if;
      result:=jsonb_build_object('id',draft_key,'draft_updated_at',draft_stamp);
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
