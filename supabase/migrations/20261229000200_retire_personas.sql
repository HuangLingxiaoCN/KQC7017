-- Only the session wrapper can select a staff identity after the cutover.
begin;
revoke execute on function public.f3_demo_api(text,text,jsonb) from public, anon, authenticated;
notify pgrst,'reload schema';
commit;
