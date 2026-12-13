-- Run only against an isolated 010 fixture, as in tests/sks-invitations-postgres.sql.
-- Set up 30 active questions with correct_choice 1 and first choice 'A', plus a study document.
begin;
do $$
declare address text:=public.sks_exam_admin_email(); actor uuid:=auth.uid();
  ref uuid; rec jsonb; seen uuid; editor uuid; started timestamptz; at_time timestamptz;
  selected jsonb; before_data jsonb; fake uuid:=gen_random_uuid(); count_jobs integer;
begin
  if has_table_privilege('authenticated','public.sks_exam_study','select') or
    has_function_privilege('anon','public.sks_exam_draw()','execute') then raise exception 'permissions'; end if;
  rec:=public.portal_admin_create_exam_invitation(address,1,'waiver',gen_random_uuid());
  ref:=(rec->>'id')::uuid;
  if ref is null then raise exception 'pilot missing'; end if;
  select count(*) into count_jobs from public.sks_exam_email_jobs;
  rec:=public.sks_exam_operation(ref,false,'open','{}',0,null);
  if rec?'study' or rec?'questions' or rec->>'status'<>'invalid' then raise exception 'wrong code'; end if;
  perform set_config('request.jwt.claim.sub',fake::text,true);
  begin
    perform public.portal_admin_pilot_attempt(ref,'open','{}',0,null);
    raise exception 'unauthorized';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',actor::text,true);
  rec:=public.portal_admin_pilot_attempt(ref,'open','{}',0,null);
  if rec->>'status' is distinct from 'ready' or rec->>'study' is null or rec?'questions' or
    exists(select from public.sks_exam_invitations where id=ref and started_at is not null) then raise exception 'study starts clock'; end if;
  rec:=public.portal_admin_pilot_attempt(ref,'start','{}',0,null);
  seen:=(rec->>'editor_id')::uuid;
  if seen is null or jsonb_array_length(rec->'questions')<>30 or rec::text like '%correct_choice%' then raise exception 'public response'; end if;
  select jsonb_object_agg(q->>'id',q->'correct_choice') into selected
    from public.sks_exam_invitations i, lateral jsonb_array_elements(i.questions) q where i.id=ref and (q->>'id')::int<=20;
  rec:=public.portal_admin_pilot_attempt(ref,'submit',selected,1,seen);
  if (rec->>'score')::int is distinct from 20 or rec->>'can_retry' is distinct from 'true'
    or rec->>'retry_at'<>rec->>'finished_at' then raise exception '20 should allow instant retry'; end if;
  if public.portal_admin_create_exam_invitation(address,3,'transfer',fake)->>'status' is distinct from 'exists'
    then raise exception 'duplicate manual invitation'; end if;
  rec:=public.portal_admin_pilot_attempt(ref,'start','{}',0,null);
  if rec->>'status'<>'finished' then raise exception 'replayed first start'; end if;
  rec:=public.portal_admin_pilot_attempt(ref,'start','{}',2,null);
  editor:=(rec->>'editor_id')::uuid;
  if editor is null or editor=seen or rec->>'attempt_no'<>'2' or rec->'answers'<>'{}'::jsonb or
    rec->>'revision'<>'0' or rec?'study' then raise exception 'fresh attempt'; end if;
  select started_at into started from public.sks_exam_invitations where id=ref;
  if public.portal_admin_pilot_attempt(ref,'start','{}',2,null)->>'status' is distinct from 'reopened'
    or public.portal_admin_pilot_attempt(ref,'submit',selected,999,seen)->>'status'<>'reopened' or
    (select started_at from public.sks_exam_invitations where id=ref)<>started then raise exception 'stale tab'; end if;
  rec:=public.portal_admin_pilot_attempt(ref,'submit','{}',1,editor);
  if rec->>'can_retry' is distinct from 'false' or (rec->>'retry_at')::timestamptz-(rec->>'finished_at')::timestamptz <> interval '168 hours'
    then raise exception 'delay'; end if;
  update public.sks_exam_invitations set started_at=clock_timestamp()-interval '168 hours',finished_at=clock_timestamp()-interval '167 hours 59 minutes' where id=ref;
  rec:=public.portal_admin_pilot_attempt(ref,'start','{}',3,null);
  if rec->>'status'<>'finished' or rec->>'can_retry'<>'false' then raise exception 'early retake'; end if;
  rec:=public.portal_admin_exam_overview('');
  if rec->'items'->0->>'can_retry'<>'false' or rec->'items'->0->'past_results'->0->>'score'<>'20' then raise exception 'admin history'; end if;
  update public.sks_exam_invitations set started_at=clock_timestamp()-interval '169 hours',finished_at=clock_timestamp()-interval '168 hours' where id=ref;
  rec:=public.portal_admin_pilot_attempt(ref,'open','{}',0,null);
  if rec->>'can_retry' is distinct from 'true' or rec->>'status'<>'finished' then raise exception 'access after delay'; end if;
  rec:=public.portal_admin_pilot_attempt(ref,'start','{}',3,null);
  if rec->>'attempt_no' is distinct from '3' then raise exception 'third'; end if;
  update public.sks_exam_invitations set started_at=clock_timestamp()-interval '46 minutes' where id=ref;
  rec:=public.portal_admin_pilot_attempt(ref,'status','{}',0,(rec->>'editor_id')::uuid);
  if rec->>'can_retry' is distinct from 'false' or rec->>'retry_at' is not null or
     jsonb_array_length(rec->'past_results')<>2 or rec->>'score'<>'0' then raise exception 'third timeout'; end if;
  if public.portal_admin_pilot_attempt(ref,'start','{}',4,null)->>'status'<>'finished' or
    (select count(*) from public.sks_exam_email_jobs)<>count_jobs then raise exception 'fourth or mail'; end if;
  rec:=public.portal_admin_create_exam_invitation(address,1,'waiver',gen_random_uuid());
  ref:=(rec->>'id')::uuid;
  rec:=public.portal_admin_pilot_attempt(ref,'start','{}',0,null);
  select jsonb_object_agg(q->>'id',ord) into selected from jsonb_array_elements(rec->'questions') q,
    lateral jsonb_array_elements_text(q->'choices') with ordinality as ch(label,ord)
    where label='A' and (q->>'id')::int<=21;
  rec:=public.portal_admin_pilot_attempt(ref,'submit',selected,1,(rec->>'editor_id')::uuid);
  if rec->>'score' is distinct from '21' or rec->>'passed'<>'true' or rec->>'retry_at' is not null or
    public.portal_admin_pilot_attempt(ref,'start','{}',2,null)->>'status'<>'finished' then raise exception 'shuffled grading'; end if;
  update public.sks_exam_control set mode='live',mail_enabled=true;
  perform public.sks_claim_exam_email();
  rec:=public.sks_register_exam_invitation('cs_live_test1','demo@example.test',1);
  ref:=(rec->>'id')::uuid;
  rec:=public.sks_exam_operation(ref,true,'start','{}',0,null);
  perform public.sks_exam_operation(ref,true,'submit','{}',1,(rec->>'editor_id')::uuid);
  if public.sks_register_exam_invitation('cs_live_test2','demo@example.test',1)->>'status' is distinct from 'review' then raise exception 'duplicate paid'; end if;
  if public.sks_claim_exam_email() is not null then raise exception 'late initial delivery'; end if;
  update public.sks_exam_email_jobs set status='failed',created_at=now()-interval '2 minutes' where invitation_id=ref;
  if not public.portal_admin_resend_exam_invitation(ref) or public.sks_claim_exam_email()->>'invitation_id' is distinct from ref::text then raise exception 'resend original'; end if;
end $$;
rollback;
