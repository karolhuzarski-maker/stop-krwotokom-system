-- Run only against a disposable database after 009, with one confirmed Central admin,
-- 30 active questions and no outstanding attempts. No mail or external calls.
begin;
do $$
declare
  actor uuid:=auth.uid(); address text:=public.sks_exam_admin_email();
  request_id uuid:=gen_random_uuid(); ref uuid; first_job jsonb; outbox jsonb; data jsonb;
  fake uuid:=gen_random_uuid(); total int;
begin
  if has_function_privilege('anon','public.portal_admin_create_exam_invitation(text,integer,text,uuid)','execute')
    or has_function_privilege('authenticated','public.sks_register_exam_invitation(text,text,integer)','execute')
    or has_table_privilege('authenticated','public.sks_exam_control','update') then raise exception 'permissions'; end if;
  perform set_config('request.jwt.claim.sub',fake::text,true);
  begin
    perform public.portal_admin_create_exam_invitation(address,1,'waiver',request_id);
    raise exception 'accepted nonadmin';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',actor::text,true);
  begin
    perform public.portal_admin_create_exam_invitation('other@example.test',1,'cash',request_id);
    raise exception 'pilot sent to another user';
  exception when insufficient_privilege then null; end;
  update public.sks_exam_questions set active=false;
  if public.portal_admin_create_exam_invitation(address,1,'cash',request_id)->>'status'<>'questions'
    then raise exception 'accepted missing bank'; end if;
  update public.sks_exam_questions set active=true;
  data:=public.portal_admin_create_exam_invitation(address,3,'waiver',request_id);
  ref:=(data->>'id')::uuid;
  if data->>'status'<>'pilot' or exists(select from public.sks_exam_email_jobs) then raise exception 'pilot leaked mail'; end if;
  if public.portal_admin_create_exam_invitation(address,3,'waiver',request_id)->>'status'<>'repeat' then raise exception 'replay'; end if;
  if public.portal_admin_create_exam_invitation(upper(address),1,'transfer',fake)->>'status'<>'exists' then raise exception 'double'; end if;
  data:=public.portal_admin_pilot_attempt(ref,'start','{}',0,null);
  if data->>'status' is distinct from 'active' or jsonb_array_length(data->'questions')<>30 or (data->'questions'->0)?'correct_choice'
    then raise exception 'pilot questions'; end if;
  data:=public.portal_admin_pilot_attempt(ref,'submit','{}',1,(data->>'editor_id')::uuid);
  if data->>'status' is distinct from 'finished' or data->>'score'<>'0' or public.portal_admin_resend_exam_invitation(ref)
    then raise exception 'pilot finish'; end if;
  data:=public.portal_admin_create_exam_invitation(address,1,'waiver',gen_random_uuid());
  ref:=(data->>'id')::uuid;
  perform public.portal_admin_pilot_attempt(ref,'start','{}',0,null);
  update public.sks_exam_invitations set started_at=now()-interval '46 minutes' where id=ref;
  perform public.portal_admin_exam_overview('');
  if not exists(select from public.sks_exam_invitations where id=ref and finished_at=started_at+interval '45 minutes'
      and correct_count=0) then raise exception 'unfinished expired pilot'; end if;
  update public.sks_exam_control set mail_enabled=true;
  perform public.sks_claim_exam_email();
  data:=public.portal_admin_create_exam_invitation(address,1,'cash',gen_random_uuid());
  ref:=(data->>'id')::uuid;
  first_job:=public.sks_claim_exam_email();
  if first_job->>'invitation_id' is distinct from ref::text or first_job->>'email'<>address or first_job->>'pilot'<>'true'
    then raise exception 'pilot recipient'; end if;
  perform public.sks_finish_exam_email((first_job->>'id')::uuid,(first_job->>'claim_id')::uuid,'accepted',gen_random_uuid(),null,0);
  if public.portal_admin_resend_exam_invitation(ref) then raise exception 'cooldown'; end if;
  update public.sks_exam_email_jobs set created_at=now()-interval '2 minutes' where invitation_id=ref;
  if not public.portal_admin_resend_exam_invitation(ref) then raise exception 'resend'; end if;
  outbox:=public.sks_claim_exam_email();
  if outbox->>'invitation_id' is distinct from ref::text or outbox->>'id'=first_job->>'id' then raise exception 'resend mismatch'; end if;
  update public.sks_exam_control set mode='manual';
  data:=public.portal_admin_create_exam_invitation('client@example.test',3,'transfer',gen_random_uuid());
  if data->>'status' is distinct from 'queued' then raise exception 'manual'; end if;
  begin
    perform public.portal_admin_pilot_attempt((data->>'id')::uuid,'start','{}',0,null);
    raise exception 'central tried to open a real test';
  exception when insufficient_privilege then null; end;
  update public.sks_exam_control set mode='live';
  if public.sks_register_exam_invitation('cs_live_1','CLIENT@example.test',3)->>'status' is distinct from 'review' or
    public.sks_register_exam_invitation('cs_live_1','client@example.test',3)->>'status' is distinct from 'review'
    then raise exception 'payment conflict'; end if;
  if (public.portal_admin_exam_overview('client@')->'items'->0->>'conflicts')::integer is distinct from 1 then raise exception 'conflict count'; end if;
  data:=public.sks_register_exam_invitation('cs_live_2','different@example.test',1);
  if data->>'status' is distinct from 'queued' or public.sks_register_exam_invitation('cs_live_2','different@example.test',1)->>'status' is distinct from 'repeat'
    then raise exception 'stripe replay'; end if;
  if public.portal_admin_create_exam_invitation('different@example.test',1,'cash',gen_random_uuid())->>'status' is distinct from 'exists'
    then raise exception 'manual after Stripe'; end if;
  select count(*) into total from public.sks_exam_email_jobs where invitation_id=(data->>'id')::uuid;
  if total<>1 then raise exception 'duplicate mail'; end if;
end $$;
rollback;
