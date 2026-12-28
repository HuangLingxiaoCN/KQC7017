set search_path=f3,extensions,public;
-- One consistent snapshot per request. A technician never receives another technician's attempt.
create function f3.dashboard(actor staff) returns jsonb language sql stable as $$
 with visible as (
  select t.*, a.holds,a.name asset_name,coalesce(f.priority,'Normal') priority,f.category
  from tasks t join assets a on a.id=t.asset left join faults f on f.id=t.fault_id
  where a.lab=actor.lab and (actor.role<>'technician' or exists(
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

-- Single client entry point. Resolve identity from the signed JWT on every call.
create function public.f3_api(action text, payload jsonb default '{}') returns jsonb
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
revoke all on all functions in schema f3 from public,anon,authenticated;
revoke all on function public.f3_api(text,jsonb) from public,anon;
grant execute on function public.f3_api(text,jsonb) to authenticated;
reset search_path;
