-- Apply after 007_stripe_exam.sql and the Centrala SKS permissions from 003.
begin;

create table public.sks_exam_email_jobs (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null references public.sks_exam_invitations(id) on delete cascade,
  initial boolean not null,
  status text not null default 'pending' check (status in (
    'pending', 'sending', 'accepted', 'delayed', 'delivered', 'bounced', 'suppressed', 'failed', 'review'
  )),
  created_at timestamptz not null default clock_timestamp(),
  available_at timestamptz not null default clock_timestamp(),
  first_attempt_at timestamptz,
  attempts integer not null default 0,
  claim_id uuid,
  provider_email_id uuid unique,
  provider_event_at timestamptz,
  last_error text
);

create unique index sks_exam_email_one_initial on public.sks_exam_email_jobs(invitation_id) where initial;
create index sks_exam_email_by_invitation on public.sks_exam_email_jobs(invitation_id, created_at desc);
create index sks_exam_email_due on public.sks_exam_email_jobs(available_at) where status in ('pending', 'sending');
alter table public.sks_exam_email_jobs enable row level security;
revoke all on public.sks_exam_email_jobs from public, anon, authenticated;

-- A legacy row without a send timestamp can represent a lost acknowledgement.
insert into public.sks_exam_email_jobs(invitation_id, initial, status, last_error)
select id, true, case when email_sent_at is null then 'review' else 'accepted' end,
  case when email_sent_at is null then 'legacy_delivery_unknown' end
from public.sks_exam_invitations;

create or replace function public.sks_register_exam_invitation(p_session text, p_email text, p_years integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare invite_id uuid;
begin
  insert into public.sks_exam_invitations as i (stripe_session_id, candidate_email, licence_years)
  values (p_session, p_email, p_years)
  on conflict (stripe_session_id) do update set stripe_session_id = excluded.stripe_session_id
  returning i.id into invite_id;

  insert into public.sks_exam_email_jobs(invitation_id, initial) values (invite_id, true)
  on conflict (invitation_id) where initial do nothing;
  return jsonb_build_object('id', invite_id);
end;
$$;

drop function public.sks_mark_exam_invitation_sent(uuid);

create function public.sks_claim_exam_email()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  moment timestamptz := clock_timestamp();
  job public.sks_exam_email_jobs%rowtype;
begin
  -- Keep automatic retries within Resend's idempotency window, including abandoned leases.
  update public.sks_exam_email_jobs set status = 'review', last_error = 'retry_window_expired', claim_id = null
  where status in ('pending', 'sending') and available_at <= moment
    and first_attempt_at <= moment - interval '23 hours';

  select * into job from public.sks_exam_email_jobs as j
  where j.status in ('pending', 'sending') and j.available_at <= moment
  order by j.available_at, j.id limit 1 for update skip locked;
  if not found then return null; end if;

  update public.sks_exam_email_jobs set status = 'sending', claim_id = gen_random_uuid(),
    attempts = attempts + 1, available_at = moment + interval '1 minute',
    first_attempt_at = coalesce(first_attempt_at, moment)
  where id = job.id returning * into job;

  return (select jsonb_build_object('id', job.id, 'claim_id', job.claim_id, 'invitation_id', i.id,
    'email', i.candidate_email, 'years', i.licence_years)
    from public.sks_exam_invitations as i where i.id = job.invitation_id);
end;
$$;

create function public.sks_finish_exam_email(
  p_job_id uuid, p_claim_id uuid, p_outcome text, p_provider_id uuid, p_error text, p_retry_after integer
)
returns void language sql security definer set search_path = '' as $$
  update public.sks_exam_email_jobs as j set
    status = case when p_outcome = 'retry' then 'pending' else p_outcome end,
    provider_email_id = coalesce(p_provider_id, j.provider_email_id),
    available_at = least(j.first_attempt_at + interval '23 hours', clock_timestamp() + make_interval(secs => greatest(
      least(3600, 60 * (1 << least(j.attempts, 6))), least(86400, coalesce(p_retry_after, 0))
    ))),
    last_error = p_error,
    claim_id = null
  where j.id = p_job_id and j.claim_id = p_claim_id and j.status = 'sending'
    and p_outcome in ('accepted', 'retry', 'failed', 'review');
$$;

create function public.sks_exam_email_event(p_job_id uuid, p_provider_id uuid, p_status text, p_event_at timestamptz)
returns void language sql security definer set search_path = '' as $$
  update public.sks_exam_email_jobs as j set
    status = p_status, provider_email_id = p_provider_id, provider_event_at = p_event_at,
    last_error = null, claim_id = null
  where (j.id = p_job_id or (p_job_id is null and j.provider_email_id = p_provider_id))
    and (j.provider_email_id is null or j.provider_email_id = p_provider_id)
    and p_status in ('accepted', 'delayed', 'delivered', 'bounced', 'suppressed', 'failed')
    and (j.provider_event_at is null or j.provider_event_at <= p_event_at)
    and (j.status not in ('delayed', 'delivered', 'bounced', 'suppressed', 'failed') or p_status <> 'accepted'
      or j.provider_event_at is null)
    and (j.status not in ('delivered', 'bounced', 'suppressed', 'failed') or p_status <> 'delayed'
      or j.provider_event_at is null);
$$;

create function public.portal_admin_list_exam_invitations(p_email text)
returns table (
  id uuid, candidate_email text, licence_years integer, created_at timestamptz,
  finished_at timestamptz, correct_count integer, mail_status text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.portal_is_admin() is distinct from true then
    raise exception 'Dostep tylko dla administratora Centrali SKS' using errcode = '42501';
  end if;
  return query
    select i.id, i.candidate_email, i.licence_years, i.created_at, i.finished_at, i.correct_count,
      j.status
    from public.sks_exam_invitations as i
    left join lateral (
      select m.status from public.sks_exam_email_jobs as m
      where m.invitation_id = i.id order by m.created_at desc, m.id desc limit 1
    ) as j on true
    where strpos(lower(i.candidate_email), lower(btrim(coalesce(p_email, '')))) > 0
    order by i.created_at desc, i.id desc limit 100;
end;
$$;

create function public.portal_admin_resend_exam_invitation(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if public.portal_is_admin() is distinct from true then
    raise exception 'Dostep tylko dla administratora Centrali SKS' using errcode = '42501';
  end if;
  perform 1 from public.sks_exam_invitations where id = p_id for update;
  if not found then raise exception 'Nie znaleziono zaproszenia' using errcode = 'P0002'; end if;

  if exists (
    select 1 from public.sks_exam_email_jobs where invitation_id = p_id
      and (status in ('pending', 'sending') or created_at > clock_timestamp() - interval '1 minute')
  ) then return false; end if;

  insert into public.sks_exam_email_jobs(invitation_id, initial) values (p_id, false);
  return true;
end;
$$;

alter table public.sks_exam_invitations add column editor_id uuid,
  add column answer_revision integer not null default 0 check (answer_revision >= 0);
create index sks_exam_started_pending on public.sks_exam_invitations(started_at)
  where started_at is not null and finished_at is null;

create function public.sks_finish_exam_attempt(p_id uuid, p_finished_at timestamptz)
returns void language sql set search_path = '' as $$
  update public.sks_exam_invitations as i set
    finished_at = least(p_finished_at, i.started_at + interval '45 minutes'),
    correct_count = (select count(*) from jsonb_array_elements(i.questions) as question
      where (i.answers -> (question.value->>'id')) = (question.value->'correct_choice'))
  where i.id = p_id and i.started_at is not null and i.finished_at is null;
$$;

create function public.sks_finish_expired_exam_attempts()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  moment timestamptz := clock_timestamp();
  invite_id uuid;
  processed integer := 0;
begin
  for invite_id in
    select id from public.sks_exam_invitations
    where finished_at is null and started_at <= moment - interval '45 minutes'
    order by started_at limit 100 for update skip locked
  loop
    perform public.sks_finish_exam_attempt(invite_id, moment);
    processed := processed + 1;
  end loop;
  return processed;
end;
$$;

drop function public.sks_exam_operation(uuid, boolean, text, jsonb);
create function public.sks_exam_operation(
  p_id uuid, p_code_verified boolean, p_action text, p_answers jsonb, p_revision integer, p_editor_id uuid
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  invitation public.sks_exam_invitations%rowtype;
  moment timestamptz;
  deadline timestamptz;
  bank jsonb;
begin
  select * into invitation from public.sks_exam_invitations where id = p_id for update;
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  moment := clock_timestamp();

  if p_code_verified is distinct from true then
    if invitation.locked_until > moment then return jsonb_build_object('status', 'locked'); end if;
    if invitation.failed_codes >= 7 then
      update public.sks_exam_invitations set failed_codes = 0, locked_until = moment + interval '15 minutes' where id = p_id;
      return jsonb_build_object('status', 'locked');
    end if;
    update public.sks_exam_invitations set failed_codes = failed_codes + 1 where id = p_id;
    return jsonb_build_object('status', 'invalid');
  end if;
  if invitation.failed_codes > 0 or invitation.locked_until is not null then
    update public.sks_exam_invitations set failed_codes = 0, locked_until = null where id = p_id;
  end if;

  if invitation.started_at is null then
    if p_action <> 'start' then return jsonb_build_object('status', 'ready'); end if;
    select jsonb_agg(to_jsonb(question) order by question.id::bigint) into bank from (
      select id::text as id, prompt, choices, correct_choice
      from public.sks_exam_questions where active order by sks_exam_questions.id limit 30
    ) as question;
    if coalesce(jsonb_array_length(bank), 0) <> 30 then return jsonb_build_object('status', 'unavailable'); end if;
    update public.sks_exam_invitations set started_at = clock_timestamp(), questions = bank
    where id = p_id returning * into invitation;
  end if;

  deadline := invitation.started_at + interval '45 minutes';
  if invitation.finished_at is null then
    moment := clock_timestamp();
    if moment >= deadline then
      perform public.sks_finish_exam_attempt(p_id, moment);
    elsif p_action in ('open', 'start') then
      -- Reopening hands editing to this tab without resetting either the deadline or answers.
      update public.sks_exam_invitations set editor_id = gen_random_uuid() where id = p_id returning * into invitation;
    elsif invitation.editor_id is null or invitation.editor_id is distinct from p_editor_id then
      return jsonb_build_object('status', 'reopened');
    elsif p_action in ('save', 'submit') and p_revision > invitation.answer_revision then
      select coalesce(jsonb_object_agg(answer.key, answer.value), '{}'::jsonb) into invitation.answers
      from jsonb_each(p_answers) as answer
      join jsonb_array_elements(invitation.questions) as question on question.value->>'id' = answer.key
      where exists (
        select 1 from jsonb_array_elements(question.value->'choices') with ordinality as choice(option_text, choice_number)
        where to_jsonb(choice.choice_number) = answer.value
      );
      update public.sks_exam_invitations set answers = invitation.answers, answer_revision = p_revision
      where id = p_id returning * into invitation;
      if p_action = 'submit' then perform public.sks_finish_exam_attempt(p_id, moment); end if;
    end if;
    select * into invitation from public.sks_exam_invitations where id = p_id;
  end if;

  if invitation.finished_at is not null then
    return jsonb_build_object('status', 'finished', 'score', invitation.correct_count,
      'total', 30, 'passed', invitation.correct_count >= 21);
  end if;
  if p_action in ('open', 'start') then
    return jsonb_build_object('status', 'active', 'answers', invitation.answers,
      'revision', invitation.answer_revision, 'editor_id', invitation.editor_id,
      'server_time', clock_timestamp(), 'deadline', deadline,
      'questions', (select jsonb_agg(question.value - 'correct_choice' order by question.question_number)
        from jsonb_array_elements(invitation.questions) with ordinality as question(value, question_number)));
  end if;
  return jsonb_build_object('status', 'active', 'revision', invitation.answer_revision,
    'server_time', clock_timestamp(), 'deadline', deadline);
end;
$$;

revoke all on function public.sks_claim_exam_email(),
  public.sks_finish_exam_email(uuid, uuid, text, uuid, text, integer),
  public.sks_exam_email_event(uuid, uuid, text, timestamptz), public.sks_finish_expired_exam_attempts(),
  public.sks_finish_exam_attempt(uuid, timestamptz), public.sks_exam_operation(uuid, boolean, text, jsonb, integer, uuid)
  from public, anon, authenticated;
grant execute on function public.sks_claim_exam_email(),
  public.sks_finish_exam_email(uuid, uuid, text, uuid, text, integer),
  public.sks_exam_email_event(uuid, uuid, text, timestamptz), public.sks_finish_expired_exam_attempts(),
  public.sks_exam_operation(uuid, boolean, text, jsonb, integer, uuid) to service_role;
revoke all on function public.portal_admin_list_exam_invitations(text), public.portal_admin_resend_exam_invitation(uuid)
  from public, anon, authenticated;
grant execute on function public.portal_admin_list_exam_invitations(text), public.portal_admin_resend_exam_invitation(uuid) to authenticated;

commit;
