begin;

create table public.sks_exam_questions (
  id bigint generated always as identity primary key,
  prompt text not null check (char_length(btrim(prompt)) > 0),
  choices text[] not null check (
    cardinality(choices) between 2 and 8
    and array_lower(choices, 1) = 1
    and array_position(choices, null) is null
  ),
  correct_choice integer not null check (correct_choice between 1 and cardinality(choices)),
  active boolean not null default true
);

create table public.sks_exam_invitations (
  id uuid primary key default gen_random_uuid(),
  stripe_session_id text not null unique,
  candidate_email text not null,
  licence_years integer not null check (licence_years in (1, 3)),
  created_at timestamptz not null default now(),
  email_sent_at timestamptz,
  failed_codes integer not null default 0,
  locked_until timestamptz,
  started_at timestamptz,
  questions jsonb,
  answers jsonb not null default '{}'::jsonb,
  finished_at timestamptz,
  correct_count integer check (correct_count between 0 and 30)
);

alter table public.sks_exam_questions enable row level security;
alter table public.sks_exam_invitations enable row level security;
revoke all on public.sks_exam_questions, public.sks_exam_invitations from public, anon, authenticated;

create function public.sks_register_exam_invitation(p_session text, p_email text, p_years integer)
returns jsonb language sql security definer set search_path = '' as $$
  insert into public.sks_exam_invitations as invitation (stripe_session_id, candidate_email, licence_years)
  values (p_session, p_email, p_years)
  on conflict (stripe_session_id) do update set stripe_session_id = excluded.stripe_session_id
  returning jsonb_build_object('id', invitation.id, 'email', invitation.candidate_email,
    'years', invitation.licence_years, 'sent', invitation.email_sent_at is not null);
$$;

create function public.sks_mark_exam_invitation_sent(p_id uuid)
returns void language sql security definer set search_path = '' as $$
  update public.sks_exam_invitations set email_sent_at = now()
  where id = p_id and email_sent_at is null;
$$;

create function public.sks_exam_operation(
  p_id uuid, p_code_verified boolean, p_action text, p_answers jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  invitation public.sks_exam_invitations%rowtype;
  moment timestamptz;
  deadline timestamptz;
  bank jsonb;
  score integer;
begin
  select * into invitation from public.sks_exam_invitations where id = p_id for update;
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  moment := clock_timestamp();

  if p_code_verified is distinct from true then
    if invitation.locked_until > moment then
      return jsonb_build_object('status', 'locked');
    end if;
    if invitation.failed_codes >= 7 then
      update public.sks_exam_invitations
      set failed_codes = 0, locked_until = moment + interval '15 minutes' where id = p_id;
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
    if coalesce(jsonb_array_length(bank), 0) <> 30 then
      return jsonb_build_object('status', 'unavailable');
    end if;
    -- Set the timer and snapshot the questions together under the invitation's row lock.
    update public.sks_exam_invitations set started_at = clock_timestamp(), questions = bank
    where id = p_id returning * into invitation;
  end if;

  if invitation.finished_at is null then
    moment := clock_timestamp();
    deadline := invitation.started_at + interval '45 minutes';
    if moment < deadline and p_action in ('save', 'submit') then
      -- Only choices that actually appear in the candidate's snapshot can be stored.
      select coalesce(jsonb_object_agg(answer.key, answer.value), '{}'::jsonb) into invitation.answers
      from jsonb_each(p_answers) as answer
      join jsonb_array_elements(invitation.questions) as question on question.value->>'id' = answer.key
      where exists (
        select 1 from jsonb_array_elements(question.value->'choices') with ordinality as choice(option_text, choice_number)
        where to_jsonb(choice.choice_number) = answer.value
      );
      update public.sks_exam_invitations set answers = invitation.answers where id = p_id;
    end if;
    if moment >= deadline or p_action = 'submit' then
      select count(*) into score from jsonb_array_elements(invitation.questions) as question
      where (invitation.answers -> (question.value->>'id')) = (question.value->'correct_choice');
      update public.sks_exam_invitations set finished_at = least(moment, deadline), correct_count = score
      where id = p_id returning * into invitation;
    end if;
  end if;

  if invitation.finished_at is not null then
    return jsonb_build_object('status', 'finished', 'score', invitation.correct_count,
      'total', 30, 'passed', invitation.correct_count >= 21);
  end if;
  return jsonb_build_object('status', 'active', 'answers', invitation.answers,
    'server_time', clock_timestamp(), 'deadline', invitation.started_at + interval '45 minutes',
    'questions', (select jsonb_agg(question.value - 'correct_choice' order by question.position)
      from jsonb_array_elements(invitation.questions) with ordinality as question(value, position)));
end;
$$;

revoke all on function public.sks_register_exam_invitation(text, text, integer) from public, anon, authenticated;
revoke all on function public.sks_mark_exam_invitation_sent(uuid) from public, anon, authenticated;
revoke all on function public.sks_exam_operation(uuid, boolean, text, jsonb) from public, anon, authenticated;
grant execute on function public.sks_register_exam_invitation(text, text, integer) to service_role;
grant execute on function public.sks_mark_exam_invitation_sent(uuid) to service_role;
grant execute on function public.sks_exam_operation(uuid, boolean, text, jsonb) to service_role;

commit;
