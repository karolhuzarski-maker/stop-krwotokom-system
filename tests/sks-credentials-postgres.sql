-- Disposable DB only after 012, confirmed owner as auth.uid(). No mail/network calls.
begin;
do $$
declare
  owner_id uuid:=auth.uid(); person uuid:=gen_random_uuid(); other uuid:=gen_random_uuid();
  today date:=(now() at time zone 'Europe/Warsaw')::date;
  stamp timestamptz; number_id text; qr text; res jsonb; reg jsonb; history jsonb;
  someone_else text; ver text; exam uuid:=gen_random_uuid();
begin
  if has_table_privilege('anon','public.sks_credentials','select')
    or has_table_privilege('authenticated','public.sks_credentials','select')
    or has_table_privilege('authenticated','public.sks_credentials','update')
    or has_table_privilege('anon','public.sks_instructor_events','select')
    or has_function_privilege('anon','public.portal_my_credential()','execute')
    or has_function_privilege('anon','public.portal_admin_credential_history(text)','execute')
    or has_function_privilege('anon','public.portal_admin_set_credential(text,timestamptz,text,text)','execute')
    or not has_function_privilege('anon','public.sks_verify_credential(text)','execute')
    then raise exception 'grant error'; end if;
  insert into auth.users(id,email) values(person,'test-a@example.test'),(other,'test-b@example.test');
  if exists(select from public.sks_credentials where user_id in (person,other)) then raise exception 'early issue'; end if;
  update public.instructor_access set enabled=true,display_name='Żaneta Test',valid_until=today where user_id=person;
  update public.instructor_access set enabled=true,display_name='Barbara Test',valid_until=today-1 where user_id=other;
  select i.updated_at,i.instructor_id,replace(c.code::text,'-','') into strict stamp,number_id,qr
    from public.instructor_access i join public.sks_credentials c using(user_id) where i.user_id=person;
  select replace(code::text,'-','') into strict someone_else from public.sks_credentials where user_id=other;
  if someone_else=qr or public.sks_verify_credential(someone_else)->>'status'<>'expired' then raise exception 'expiry'; end if;
  res:=public.sks_verify_credential(qr);
  if res->>'status' is distinct from 'active' or res->>'display_name'<>'Żaneta Test'
    or res-array['checked_at','display_name','instructor_id','status','valid_until']<>'{}'::jsonb
    or public.sks_verify_credential(number_id)<> '{"status":"unknown"}'::jsonb
    or public.sks_verify_credential(repeat('0',32))<> '{"status":"unknown"}'::jsonb
    or public.sks_verify_credential(null)<> '{"status":"unknown"}'::jsonb
    then raise exception 'lookup response'; end if;
  perform set_config('request.jwt.claim.sub',person::text,true);
  if public.portal_my_credential()->>'code' is distinct from qr then raise exception 'wrong own code'; end if;
  begin
    perform public.portal_admin_set_credential(number_id,stamp,'suspend','Test');
    raise exception 'non-owner write';
  exception when insufficient_privilege then null;end;
  begin
    perform public.portal_admin_credential_history(number_id);raise exception 'non-owner history';
  exception when insufficient_privilege then null;end;
  begin
    perform public.portal_admin_credential_desk();raise exception 'non-owner registry';
  exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  if (select public.portal_admin_set_credential(i.instructor_id,i.updated_at,'revoke','Test')->>'status'
      from public.instructor_access i where user_id=owner_id) is distinct from 'protected' then raise exception 'self-lock'; end if;
  if public.portal_admin_set_credential(number_id,stamp,'resume','Test')->>'status'<>'invalid'
    or public.portal_admin_set_credential(number_id,stamp,'revoke','   ')->>'status'<>'invalid'
    or public.portal_admin_set_credential(number_id,stamp - interval '1 minute','suspend','Test')->>'status'<>'stale'
    or public.portal_admin_set_credential(number_id,stamp,'suspend','Private review')->>'status'<>'saved'
    then raise exception 'suspend'; end if;
  select j into strict reg from jsonb_array_elements(public.portal_admin_credential_desk()->'profiles') j
    where j->>'instructor_id'=number_id;
  res:=public.sks_verify_credential(qr);
  if reg->>'status'<>'suspended' or reg->>'code'<>qr or res->>'status'<>'inactive'
    or res::text like '%Private%' or res::text like '%suspend%' then raise exception 'leak/hold'; end if;
  perform set_config('request.jwt.claim.sub',person::text,true);
  if public.portal_my_credential() is not null or public.portal_has_access() then raise exception 'still active'; end if;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  begin
    update public.instructor_access set enabled=true where user_id=person;
    raise exception 'bypass via update';
  exception when check_violation then null; end;
  update public.sks_exam_control set mode='manual',mail_enabled=true;
  insert into public.sks_exam_invitations(id,candidate_email,licence_years,source,manual_request,invited_by,pilot,finished_at,correct_count)
    values(exam,'test-a@example.test',1,'waiver',gen_random_uuid(),auth.uid(),false,now(),30);
  select j->>'version' into strict ver from jsonb_array_elements(public.portal_admin_credential_desk()->'cases') j where j->>'id'=exam::text;
  begin
    perform public.portal_admin_instructor_decision(exam,'activate','test-a@example.test','Żaneta','Test',ver);
    raise exception 'bypass via exam';
  exception when check_violation then null;end;
  if public.portal_admin_set_credential(number_id,(reg->>'stamp')::timestamptz,'revoke','Confirmed rule')->>'status'<>'saved'
    then raise exception 'revoke'; end if;
  select j into strict reg from jsonb_array_elements(public.portal_admin_credential_desk()->'profiles') j where j->>'instructor_id'=number_id;
  if reg->>'status'<>'revoked' or public.sks_verify_credential(qr)->>'status'<>'inactive' then raise exception 'revoked'; end if;
  res:=public.portal_admin_set_credential(number_id,(reg->>'stamp')::timestamptz,'resume','Resolved');
  if res->>'status'<>'saved' then raise exception 'restore %',res;end if;
  if public.sks_verify_credential(qr)->>'status'<>'active' then raise exception 'restore status';end if;
  history:=public.portal_admin_credential_history(number_id);
  if jsonb_array_length(history)<>3 or history->0->>'event'<>'resume' or history->2->>'reason'<>'Private review'
    then raise exception 'history';end if;
  update public.instructor_access set valid_until=today+150,display_name='Zofia Test' where user_id=person;
  res:=public.sks_verify_credential(qr);
  if res->>'display_name' is distinct from 'Zofia Test' or (res->>'valid_until')::date<>today+150 then raise exception 'renewal';end if;
  select i.updated_at,i.instructor_id into stamp,number_id from public.instructor_access i where i.user_id=other;
  perform public.portal_admin_set_credential(number_id,stamp,'suspend','Test');
  select updated_at into stamp from public.instructor_access where user_id=other;
  perform public.portal_admin_set_credential(number_id,stamp,'resume','Test');
  if public.sks_verify_credential(someone_else)->>'status'<>'expired' then raise exception 'resumed past expiry'; end if;
end $$;
rollback;
