-- Run as the database owner after 015. No mail or network calls. Requires the
-- existing confirmed admin. Only synthetic instructor rows are written, then rolled back.
begin;
set local statement_timeout = '15s';
set local lock_timeout = '2s';
do $$
declare
  person uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); owner_id uuid;
begin
  if has_table_privilege('anon','public.sks_instructor_qualifications','SELECT')
     or has_function_privilege('anon','public.portal_admin_set_qualification(text,timestamptz,jsonb,text,text)','EXECUTE')
     or has_schema_privilege('anon','sks_private','USAGE') then raise exception 'anonymous grants'; end if;
  select a.user_id into strict owner_id from public.portal_admins a join auth.users u on u.id=a.user_id
    where u.email_confirmed_at is not null;
  insert into auth.users(id,email) values(person, person::text||'@example.test'),(other, other::text||'@example.test');
  update public.instructor_access set enabled=true,display_name='Profil testowy',valid_until=current_date+7
    where user_id=person;
  perform set_config('testq.admin',owner_id::text,true);
  perform set_config('testq.person',person::text,true);
  perform set_config('testq.other',other::text,true);
end $$;

set local role authenticated;
do $$
declare
  person uuid:=current_setting('testq.person')::uuid; other uuid:=current_setting('testq.other')::uuid;
  original jsonb; reg jsonb; response jsonb; code text; number_id text; stamp timestamptz;
begin
  perform set_config('request.jwt.claim.sub',person::text,true);
  insert into public.sks_instructor_qualifications(user_id,kind) values(person,'Ratownik KPP');
  update public.sks_instructor_qualifications set kind='Inne',custom_label='Lekarz SOR' where user_id=person;
  if not found then raise exception 'own update'; end if;
  original:=public.portal_my_credential();
  code:=original->>'code';
  number_id:=original->>'instructor_id';
  if number_id is null or code is null or original ? 'qualification' then raise exception 'credential'; end if;
  if public.sks_verify_credential(code)::text like '%Lekarz SOR%' then raise exception 'public QR'; end if;
  begin
    update public.sks_instructor_qualifications set custom_label='<bad>' where user_id=person;
    raise exception 'invalid input accepted';
  exception when check_violation then null; end;
  begin
    insert into public.sks_instructor_qualifications(user_id,kind) values(other,'Pielęgniarz');
    raise exception 'foreign insert';
  exception when insufficient_privilege then null; end;
  begin
    perform public.portal_admin_set_qualification(number_id,now(),null,'Pielęgniarz',null);
    raise exception 'ordinary user used admin action';
  exception when insufficient_privilege then null; end;
  begin
    perform public.portal_admin_credential_desk();
    raise exception 'ordinary user read admin desk';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',other::text,true);
  if exists(select from public.sks_instructor_qualifications) then raise exception 'foreign read'; end if;
  delete from public.sks_instructor_qualifications where user_id=person;
  if found then raise exception 'foreign delete'; end if;
  begin
    insert into public.sks_instructor_qualifications(user_id,kind) values(other,'Pielęgniarka');
    raise exception 'inactive insert';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',current_setting('testq.admin'),true);
  select item into strict reg from jsonb_array_elements(public.portal_admin_credential_desk()->'profiles') item
    where item->>'instructor_id'=number_id;
  if reg->>'qualification' is distinct from 'Lekarz SOR' or reg->>'qualification_kind' is distinct from 'Inne'
    then raise exception 'admin read'; end if;
  stamp:=(reg->>'stamp')::timestamptz;
  if public.portal_admin_set_qualification(number_id,stamp,null,'Pielęgniarz',null)->>'status'
    is distinct from 'stale' then raise exception 'concurrent update'; end if;
  response:=public.portal_admin_set_qualification(number_id,stamp,'{"kind":"Inne","custom_label":"Lekarz SOR"}','Pielęgniarka',null);
  if response->>'status' is distinct from 'saved' then raise exception 'admin edit'; end if;
  response:=public.portal_admin_set_qualification(number_id,stamp,'{"kind":"Pielęgniarka","custom_label":null}',null,null);
  if response->>'status' is distinct from 'saved' then raise exception 'clear'; end if;
  if public.portal_admin_set_qualification(number_id,stamp,null,'Inne',repeat('A',101))->>'status'
    is distinct from 'invalid' then raise exception 'length'; end if;
  response:=public.portal_admin_set_qualification(number_id,stamp,null,'Ratownik medyczny',null);
  if response->>'kind' is distinct from 'Ratownik medyczny' then raise exception 'admin create'; end if;
  perform set_config('request.jwt.claim.sub',person::text,true);
  if public.portal_my_credential() is distinct from original then raise exception 'changed ID'; end if;
  delete from public.sks_instructor_qualifications where user_id=person and kind='Ratownik medyczny';
  if not found then raise exception 'read back or clear'; end if;
end $$;
reset role;
select 'OK' as checks;
rollback;
