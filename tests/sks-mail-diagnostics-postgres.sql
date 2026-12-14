-- Exercise the manual mail flow using a synthetic address inside a rollback.
-- Requires manual mode and a working worker. No calls to the worker or email provider.
begin;
do $test$
declare
  admin_id uuid;
  inv_id uuid;
  before_inv jsonb;
  item jsonb;
  addr text := 'sks-mail-' || gen_random_uuid()::text || '@example.test';
begin
  if exists (select 1 from pg_trigger where not tgisinternal and tgrelid in
      ('public.sks_exam_invitations'::regclass, 'public.sks_exam_email_jobs'::regclass)) then
    raise exception 'Unexpected triggers';
  end if;
  if not exists (select 1 from public.sks_exam_control where mode='manual') then raise exception 'Manual mode required'; end if;
  if has_function_privilege('anon','public.portal_admin_exam_overview(text)','execute')
     or has_table_privilege('authenticated','public.sks_exam_email_jobs','select') then
    raise exception 'Queue permissions';
  end if;
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin
    perform public.portal_admin_exam_overview(addr);
    raise exception 'Unexpected access for non-admin';
  exception when insufficient_privilege then null;
  end;
  select user_id into strict admin_id from public.portal_admins limit 1;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  insert into public.sks_exam_invitations(candidate_email,licence_years,source,manual_request,invited_by,pilot)
    values(addr,1,'waiver',gen_random_uuid(),admin_id,false) returning id into inv_id;
  insert into public.sks_exam_email_jobs(invitation_id,initial,status,last_error,created_at)
    values(inv_id,true,'failed','validation_error_test_domain',now()-interval '2 minutes');
  item:=public.portal_admin_exam_overview(addr)->'items'->0;
  if (item->>'mail_error_pl') is null or (item->>'mail_error_pl') not like '%resend.dev%'
    or item ? 'last_error' then raise exception 'Missing admin explanation'; end if;
  update public.sks_exam_email_jobs set last_error='untrusted-text' where invitation_id=inv_id;
  if public.portal_admin_exam_overview(addr)::text like '%untrusted-text%' then raise exception 'Leaked raw error'; end if;
  select to_jsonb(i) into strict before_inv from public.sks_exam_invitations i where id=inv_id;
  if public.portal_admin_resend_exam_invitation(inv_id) is not true then raise exception 'Resend unavailable'; end if;
  if (select count(*) from public.sks_exam_email_jobs where invitation_id=inv_id and not initial and status='pending') <> 1
     or (select to_jsonb(i) from public.sks_exam_invitations i where id=inv_id) is distinct from before_inv then
    raise exception 'Resend changed invitation or attempts';
  end if;
  item:=public.portal_admin_exam_overview(addr)->'items'->0;
  if item->>'mail_status' is distinct from 'pending' or item->>'mail_error_pl' is not null then
    raise exception 'Stale reason';
  end if;
  -- Discard the fixture even if a tool commits the outer transaction.
  raise exception 'Discard test data' using errcode='ZX001';
exception when sqlstate 'ZX001' then null;
end $test$;
rollback;
