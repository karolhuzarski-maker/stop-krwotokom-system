\set ON_ERROR_STOP on
-- Run against a disposable PostgreSQL instance. The portal's Auth dependencies are stubbed here.
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
create table public.instructor_access (
  instructor_id text, display_name text, enabled boolean, valid_until date, created_at timestamptz, user_id uuid
);

\ir ../backend/003_centrala_sks.sql
\ir ../backend/007_stripe_exam.sql
select public.sks_register_exam_invitation('cs_test_legacy', 'legacy@example.test', 1);
\ir ../backend/008_stripe_exam_reliability.sql

insert into public.sks_exam_questions(prompt, choices, correct_choice)
select 'Fixture ' || n, array['A', 'B'], 1 from generate_series(1, 30) as n;
insert into auth.users values ('7eedf1b3-2fc1-422d-be73-330ad4a34cd3', 'admin@example.test');
insert into public.portal_admins(user_id) values ('7eedf1b3-2fc1-422d-be73-330ad4a34cd3');

do $$
declare
  annual uuid;
  other uuid;
  editing uuid;
  old_editor uuid;
  job jsonb;
  expired_claim jsonb;
  state jsonb;
  chosen jsonb;
  updated_again boolean;
  processed integer;
  provider_id uuid := '440783ce-3b4b-4aeb-98c3-def253918fe7';
begin
  if has_table_privilege('authenticated', 'public.sks_exam_email_jobs', 'SELECT') or
    has_function_privilege('anon', 'public.sks_claim_exam_email()', 'EXECUTE') or
    has_function_privilege('authenticated', 'public.sks_exam_operation(uuid, boolean, text, jsonb, integer, uuid)', 'EXECUTE') then
    raise exception 'Exam jobs or answers can be accessed by an unexpected role';
  end if;
  if not exists (select 1 from public.sks_exam_email_jobs where status = 'review' and last_error = 'legacy_delivery_unknown') then
    raise exception 'A legacy invitation with unknown delivery must wait for operator review';
  end if;

  annual := (public.sks_register_exam_invitation('cs_test_annual', 'one@example.test', 1)->>'id')::uuid;
  if (public.sks_register_exam_invitation('cs_test_annual', 'other@example.test', 3)->>'id')::uuid is distinct from annual or
    (select count(*) from public.sks_exam_email_jobs where invitation_id = annual) <> 1 then
    raise exception 'Repeated Stripe payment queued more than one invitation';
  end if;
  job := public.sks_claim_exam_email();
  if job->>'email' is distinct from 'one@example.test' or (job->>'invitation_id')::uuid is distinct from annual or
    public.sks_claim_exam_email() is not null then
    raise exception 'Original recipient or exclusive claim was lost';
  end if;
  perform public.sks_exam_email_event((job->>'id')::uuid, provider_id, 'delivered', clock_timestamp());
  perform public.sks_finish_exam_email((job->>'id')::uuid, (job->>'claim_id')::uuid, 'accepted', provider_id, null, 0);
  perform public.sks_exam_email_event((job->>'id')::uuid, provider_id, 'accepted', clock_timestamp());
  if (select status from public.sks_exam_email_jobs where id = (job->>'id')::uuid) <> 'delivered' then
    raise exception 'A late send acknowledgement reverted the delivery state';
  end if;

  other := (public.sks_register_exam_invitation('cs_test_other', 'two@example.test', 3)->>'id')::uuid;
  job := public.sks_claim_exam_email();
  update public.sks_exam_email_jobs set first_attempt_at = clock_timestamp() - interval '25 hours',
    available_at = clock_timestamp() - interval '1 minute' where id = (job->>'id')::uuid;
  expired_claim := public.sks_claim_exam_email();
  if expired_claim is not null or
    (select status from public.sks_exam_email_jobs where id = (job->>'id')::uuid) is distinct from 'review' then
    raise exception 'Automatic retries should stop before the provider deduplication window expires';
  end if;

  begin
    perform public.portal_admin_resend_exam_invitation(annual);
    raise exception 'A user outside Centrala SKS requested a resend';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', '7eedf1b3-2fc1-422d-be73-330ad4a34cd3', true);
  update public.sks_exam_email_jobs set created_at = clock_timestamp() - interval '2 minutes' where invitation_id = annual;
  if public.portal_admin_resend_exam_invitation(annual) is distinct from true then
    raise exception 'An administrator could not enqueue a resend';
  end if;
  updated_again := public.portal_admin_resend_exam_invitation(annual);
  if updated_again is distinct from false or
    (select count(*) from public.portal_admin_list_exam_invitations('one@example.test') where mail_status = 'pending') <> 1 then
    raise exception 'A manual resend must reuse the invitation and deduplicate operator double clicks';
  end if;

  state := public.sks_exam_operation(annual, true, 'start', '{}', 0, null);
  editing := (state->>'editor_id')::uuid;
  if state->>'status' is distinct from 'active' or jsonb_array_length(state->'questions') is distinct from 30 or
    (state->'questions'->0) ? 'correct_choice' then
    raise exception 'Active attempt did not load exactly 30 private questions';
  end if;
  select jsonb_object_agg(id::text, 1) into chosen from (select id from public.sks_exam_questions order by id limit 21) as q;
  perform public.sks_exam_operation(annual, true, 'save', chosen, 2, editing);
  perform public.sks_exam_operation(annual, true, 'save', '{}', 1, editing);
  state := public.sks_exam_operation(annual, true, 'open', '{}', 0, null);
  old_editor := editing;
  editing := (state->>'editor_id')::uuid;
  if state->'answers' is distinct from chosen or (state->>'revision')::integer is distinct from 2 or
    editing is not distinct from old_editor or
    public.sks_exam_operation(annual, true, 'submit', '{}', 3, old_editor)->>'status' is distinct from 'reopened' then
    raise exception 'An older draft or tab could overwrite newer answers';
  end if;
  state := public.sks_exam_operation(annual, true, 'submit', chosen, 3, editing);
  if state is distinct from '{"status":"finished","score":21,"total":30,"passed":true}'::jsonb then
    raise exception 'A valid submission must pass at 21/30';
  end if;

  state := public.sks_exam_operation(other, true, 'start', '{}', 0, null);
  perform public.sks_exam_operation(other, true, 'save', chosen, 1, (state->>'editor_id')::uuid);
  update public.sks_exam_invitations set started_at = clock_timestamp() - interval '46 minutes' where id = other;
  processed := public.sks_finish_expired_exam_attempts();
  if processed is distinct from 1 or public.sks_finish_expired_exam_attempts() is distinct from 0 or
    not exists (select 1 from public.sks_exam_invitations where id = other and correct_count = 21
      and finished_at = started_at + interval '45 minutes') then
    raise exception 'An expired test must be graded exactly once without a browser request';
  end if;
end;
$$;
