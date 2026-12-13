-- Disposable DB only: 001, 003 and 007–011 with confirmed owner and claim set.
-- Emulate Auth locally. No network calls.
begin;
do $$
declare
  owner_id uuid:=auth.uid(); test_user uuid:=gen_random_uuid(); exam uuid:=gen_random_uuid();
  other uuid:=gen_random_uuid(); res jsonb; ticket uuid; desk jsonb; row_a public.instructor_access%rowtype;
  before_expiry date; prev timestamptz; address text:='fixture@example.test'; v text;
begin
  if has_table_privilege('authenticated','public.sks_instructor_events','select') or
    has_function_privilege('authenticated','public.sks_finish_instructor(uuid,uuid,uuid)','execute')
    or has_function_privilege('anon','public.portal_admin_instructor_desk()','execute')
    then raise exception 'permissions'; end if;
  perform set_config('request.jwt.claim.sub',test_user::text,true);
  begin
    perform public.portal_admin_instructor_desk();
    raise exception 'non-admin read';
  exception when insufficient_privilege then null; end;
  begin
    perform public.portal_admin_correct_instructor('dummy',now(),'Adam','Test','');
    raise exception 'non-admin edit';
  exception when insufficient_privilege then null; end;
  begin
    perform public.portal_admin_instructor_decision(exam,'invite',address,'Adam','Test','new');
    raise exception 'non-admin grant';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  insert into public.sks_exam_invitations(id,candidate_email,licence_years,source,manual_request,invited_by,pilot,finished_at,correct_count)
    values(exam,address,3,'transfer',gen_random_uuid(),auth.uid(),true,now(),22);
  if public.portal_admin_instructor_decision(exam,'invite',address,'Adam','Test','new')->>'status'<>'locked'
    then raise exception 'pilot'; end if;
  update public.sks_exam_control set mode='manual',mail_enabled=true;
  if public.portal_admin_instructor_decision(exam,'invite',address,'Adam','Test','new')->>'status'<>'ineligible'
    then raise exception 'pilot attempt'; end if;
  update public.sks_exam_invitations set pilot=false,correct_count=20 where id=exam;
  if public.portal_admin_instructor_decision(exam,'invite',address,'Adam','Test','new')->>'status'<>'ineligible'
    then raise exception 'failed'; end if;
  update public.sks_exam_invitations set correct_count=21 where id=exam;
  if public.portal_admin_instructor_decision(exam,'invite','other@example.test','Adam','Test','new')->>'status'<>'mismatch'
    then raise exception 'wrong email'; end if;
  insert into public.sks_exam_payment_review(stripe_session_id,invitation_id,years) values('cs_live_placeholder',exam,3);
  if public.portal_admin_instructor_decision(exam,'invite',address,'Adam','Test','new')->>'status'<>'conflict'
    then raise exception 'payment review'; end if;
  update public.sks_exam_payment_review set resolved_at=now() where invitation_id=exam;
  perform public.portal_admin_instructor_decision(exam,'decline',address,null,null,null);
  if public.portal_admin_instructor_decision(exam,'invite',address,'Adam','Test','new')->>'status'<>'locked'
    then raise exception 'declined'; end if;
  perform public.portal_admin_instructor_decision(exam,'restore',address,null,null,null);
  desk:=public.portal_admin_instructor_desk();
  if not exists (select from jsonb_array_elements(desk->'cases') j where j->>'id'=exam::text and j->>'version'='new') then raise exception 'missing from queue'; end if;
  res:=public.portal_admin_instructor_decision(exam,'invite',address,'Adam','Test','new');
  ticket:=(res->>'ticket')::uuid;
  if res->>'status' is distinct from 'reserved' then raise exception 'reservation %',res; end if;
  if public.portal_admin_instructor_decision(exam,'invite',address,'Adam','Test','new')->>'status'<>'busy'
    then raise exception 'double'; end if;
  if public.sks_finish_instructor(exam,ticket,null)->>'status'<>'retry' then raise exception 'mail failure'; end if;
  res:=public.portal_admin_instructor_decision(exam,'invite',address,'Anna Maria','Kowalska-Łęcka','new');
  ticket:=(res->>'ticket')::uuid;
  if public.sks_finish_instructor(exam,gen_random_uuid(),test_user)->>'status'<>'stale' then raise exception 'invalid ticket'; end if;
  insert into auth.users(id,email,email_confirmed_at) values(test_user,address,null);
  -- Simulate separate Auth transaction start.
  update public.instructor_access set created_at=clock_timestamp() where user_id=test_user;
  res:=public.sks_finish_instructor(exam,ticket,test_user);
  if res->>'status' is distinct from 'approved' then raise exception 'approval %',res; end if;
  if public.sks_finish_instructor(exam,ticket,test_user)->>'status'<>'stale' then raise exception 'ticket replay'; end if;
  if public.portal_admin_instructor_decision(exam,'invite',address,'Adam','Test','new')->>'status'<>'already'
    then raise exception 'double renewal'; end if;
  select * into strict row_a from public.instructor_access where user_id=test_user;
  before_expiry:=row_a.valid_until;
  if not row_a.enabled or row_a.display_name<>'Anna Maria Kowalska-Łęcka' or
    before_expiry is distinct from ((now() at time zone 'Europe/Warsaw')::date + interval '3 years')::date
    then raise exception 'licence'; end if;
  begin
    perform public.portal_admin_correct_instructor(row_a.instructor_id,row_a.updated_at,'<bad>','Test','');
    raise exception 'invalid name accepted';
  exception when raise_exception then if sqlerrm<>'invalid_name' then raise;end if;end;
  if public.portal_admin_correct_instructor(row_a.instructor_id,row_a.updated_at-interval '1 second','Adam','Test','')->>'status'<>'stale'
    then raise exception 'stale edit'; end if;
  if public.portal_admin_correct_instructor(row_a.instructor_id,row_a.updated_at,'  Łukasz  ','O''Brien','other@example.test')->>'status'<>'saved'
    then raise exception 'correct'; end if;
  if not exists(select from public.instructor_access i join auth.users u on u.id=i.user_id
      where u.id=test_user and i.instructor_id=row_a.instructor_id and i.enabled and i.valid_until=before_expiry
      and u.email=address and i.contact_email='other@example.test' and i.display_name='Łukasz O''Brien')
    then raise exception 'identity changed'; end if;
  update auth.users set email_confirmed_at=now() where id=test_user;
  insert into public.sks_exam_invitations(id,candidate_email,licence_years,source,manual_request,invited_by,pilot,finished_at,correct_count)
    values(other,address,1,'waiver',gen_random_uuid(),auth.uid(),false,now(),30);
  select j->>'version' into strict v from jsonb_array_elements(public.portal_admin_instructor_desk()->'cases') j where j->>'id'=other::text;
  if public.portal_admin_instructor_decision(other,'invite',address,'Nowa','Osoba',v)->>'status'<>'stale'
    then raise exception 'duplicate account'; end if;
  res:=public.portal_admin_instructor_decision(other,'activate',address,'Łukasz','O''Brien',v);
  if (res->>'target')::uuid is distinct from test_user then raise exception 'wrong existing user'; end if;
  res:=public.sks_finish_instructor(other,(res->>'ticket')::uuid,test_user);
  if res->>'status' is distinct from 'approved'
    or (select valid_until from public.instructor_access where user_id=test_user)<>(before_expiry+interval '1 year')::date
    then raise exception 'extension %',res; end if;
  if exists(select from public.sks_exam_email_jobs where invitation_id in (exam,other)) then raise exception 'exam mail'; end if;
end $$;
rollback;
