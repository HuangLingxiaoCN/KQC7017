-- Install assessment sessions before the Pages cutover. The next migration
-- retires the original persona endpoint once the new client is available.
begin;
create extension if not exists pgcrypto with schema extensions;
create table f3_demo.assessor_accounts(
 staff_id text primary key references f3_demo.staff(id),
 email text unique not null,
 password_hash text not null,
 failures int not null default 0,
 retry_at timestamptz
);
create table f3_demo.assessor_sessions(
 fingerprint bytea primary key,
 staff_id text not null references f3_demo.assessor_accounts(staff_id) on delete cascade,
 login_role text not null check (login_role in ('manager','technician')),
 expires_at timestamptz not null
);
alter table f3_demo.assessor_accounts enable row level security;
alter table f3_demo.assessor_sessions enable row level security;
revoke all on f3_demo.assessor_accounts, f3_demo.assessor_sessions from public, anon, authenticated;

-- Synthetic teaching accounts. No account has database or project administration privileges.
insert into f3_demo.assessor_accounts(staff_id,email,password_hash) values
 ('M1','manager1@labwork.test','$2a$10$NiLy.mclqB/RdTk3LimXBOzU0TO/hKBKAcPawH3W0gZa8O8.R39MG'),
 ('M2','manager2@labwork.test','$2a$10$mOSN6CZI58e/UcjmIbr1GOJuYv.GiBMu5ieGiWqblXwEy6g63I23q'),
 ('T1','tech1@labwork.test','$2a$10$ODKNqPDzotxNPBh76uoqq.37ZwS//mZa/NgWTUZxmlEiuAFqxrpI6'),
 ('T2','tech2@labwork.test','$2a$10$x7rrorm8ZDnXnIUted3iYu1/QvY2z.fmgIRNiZe91fGhMmDw5ZVKe');

create function public.f3_sign_in(email_input text,password_input text,required_role text)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,f3_demo,extensions,pg_temp as $$
declare
 a assessor_accounts; s staff; secret text;
 denied constant jsonb := '{"denied":true}';
begin
 if required_role is null or required_role not in ('manager','technician')
    or coalesce(octet_length(password_input),0) not between 1 and 72
    or coalesce(length(email_input),0) not between 1 and 160 then return denied; end if;
 select * into a from assessor_accounts where email=lower(trim(email_input)) for update;
 if not found then
   perform extensions.crypt(password_input,(select password_hash from assessor_accounts limit 1));
   return denied;
 end if;
 if a.retry_at > clock_timestamp() then return denied; end if;
 if extensions.crypt(password_input,a.password_hash) is distinct from a.password_hash then
   update assessor_accounts set
    failures=case when failures>=4 then 0 else failures+1 end,
    retry_at=case when failures>=4 then clock_timestamp()+interval '30 seconds' end
    where staff_id=a.staff_id;
   return denied;
 end if;
 select * into s from staff where id=a.staff_id and lab='EL' and active and role=required_role;
 if not found then return denied; end if;
 update assessor_accounts set failures=0,retry_at=null where staff_id=s.id;
 delete from assessor_sessions where expires_at<=clock_timestamp();
 secret:=encode(extensions.gen_random_bytes(32),'hex');
 insert into assessor_sessions values
  (extensions.digest(secret,'sha256'),s.id,s.role,clock_timestamp()+interval '4 hours');
 return jsonb_build_object('session',secret);
end $$;

create function public.f3_session_api(session_key text,action text,payload jsonb default '{}',events_view boolean default false)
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
revoke all on function public.f3_sign_in(text,text,text), public.f3_session_api(text,text,jsonb,boolean) from public;
grant execute on function public.f3_sign_in(text,text,text), public.f3_session_api(text,text,jsonb,boolean) to anon;
notify pgrst,'reload schema';
commit;
