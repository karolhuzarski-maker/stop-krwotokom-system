-- After 016. Exercise the public API with synthetic rows only, then roll back.
begin;
set local statement_timeout = '15s';
set local lock_timeout = '2s';
do $$
declare
  person uuid;
  n text;
  idx integer;
  today date := (now() at time zone 'Europe/Warsaw')::date;
begin
  if has_any_column_privilege('anon','public.instructor_access','select')
    or has_any_column_privilege('anon','public.sks_credentials','select')
    or has_table_privilege('anon','sks_lookup.request_counts','select,insert,update,delete')
    or has_table_privilege('authenticated','sks_lookup.request_counts','select,insert,update,delete')
    or not has_function_privilege('anon','public.sks_verify_instructor_number(text)','execute')
    or not has_function_privilege('authenticated','public.sks_verify_instructor_number(text)','execute')
    then raise exception 'Unexpected permissions'; end if;
  for idx in 1..6 loop
    person := gen_random_uuid();
    insert into auth.users(id,email) values(person,person::text||'@example.test');
    update public.instructor_access set display_name='Test SKS', enabled=true,
      valid_until=case when idx=2 then today-1 else today end
      where user_id=person returning instructor_id into strict n;
    if idx=3 then update public.instructor_access set enabled=false where user_id=person; end if;
    if idx in (4,5) then
      update public.sks_credentials set restriction=case when idx=4 then 'suspended' else 'revoked' end
        where user_id=person;
    end if;
    if idx=6 then update public.instructor_access set valid_until=null where user_id=person; end if;
    perform set_config('testnumber.n'||idx,n,true);
  end loop;
  perform set_config('request.headers',jsonb_build_object('cf-connecting-ip',gen_random_uuid())::text,true);
end $$;
set local role anon;
do $$
declare
  idx integer;
  reply jsonb;
begin
  if public.sks_verify_instructor_number(null) <> '{"status":"invalid"}'
    or public.sks_verify_instructor_number('SKS-I-2026-%') <> '{"status":"invalid"}'
    or public.sks_verify_instructor_number('SKS-I-2026-001x') <> '{"status":"invalid"}'
    then raise exception 'Invalid input accepted'; end if;
  for idx in 1..6 loop
    reply := public.sks_verify_instructor_number(current_setting('testnumber.n'||idx));
    if reply-array['status','checked_at'] <> '{}'::jsonb or reply->>'checked_at' is null
      or reply->>'status' is distinct from (case when idx=1 then 'active' else 'unconfirmed' end)
      then raise exception 'Incorrect status or private data in response, case %',idx; end if;
  end loop;
  for idx in 7..21 loop
    reply := public.sks_verify_instructor_number('SKS-I-0000-000');
    if reply->>'status' is distinct from (case when idx>20 then 'limited' else 'unconfirmed' end)
      then raise exception 'Unknown number or rate limit, case %',idx; end if;
  end loop;
end $$;
reset role;
set local role authenticated;
do $$
begin
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  if public.sks_verify_instructor_number(current_setting('testnumber.n1'))->>'status' is distinct from 'active'
    then raise exception 'Authenticated check'; end if;
end $$;
reset role;
select 'OK' as checks;
rollback;
