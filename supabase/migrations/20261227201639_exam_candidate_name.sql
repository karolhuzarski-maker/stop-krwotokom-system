-- Candidate identity belongs to the exam, independent of the person paying.
-- The old checkout and old tabs can continue during a staged rollout.
set local lock_timeout = '2s';
alter table public.sks_exam_invitations
  add column candidate_first text,
  add column candidate_last text,
  add column candidate_name_required boolean not null default false,
  add constraint sks_exam_candidate_name_pair check (
    (candidate_first is null and candidate_last is null) or
    (candidate_first is not null and candidate_last is not null
     and char_length(candidate_first) between 1 and 80
     and char_length(candidate_last) between 1 and 80
     and char_length(candidate_first) + char_length(candidate_last) <= 159)
  ) not valid;

CREATE OR REPLACE FUNCTION public.sks_exam_operation(p_id uuid, p_code_verified boolean, p_action text, p_answers jsonb, p_revision integer, p_editor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  invitation public.sks_exam_invitations%rowtype;
  moment timestamptz;
  deadline timestamptz;
  bank jsonb;
  next_at timestamptz;
  did_start boolean:=false;
  first_input text;
  last_input text;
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

  if invitation.started_at is null and p_action is distinct from 'start' then
    return jsonb_build_object('status','ready','attempt_no',1,
      'study',(select material from public.sks_exam_study where singleton));
  end if;
  -- Only an explicit start with the expected number consumes a retake.
  -- On start the old revision field carries the requested attempt (0 = initial).
  -- This preserves the existing signed Edge transport. Other actions use answer revisions.
  next_at:=public.sks_exam_retry_at(invitation.finished_at,invitation.correct_count,invitation.attempt_no);
  if p_action='start' and (
      (invitation.started_at is null and p_revision=0) or
      (next_at is not null and moment>=next_at and p_revision=invitation.attempt_no+1)
    ) then
    -- This RPC also carries the initial start payload. It is never an answer snapshot.
    -- Only a verified first start under the invitation row lock may set the names.
    if invitation.started_at is null and not invitation.pilot then
      if p_answers ? 'candidate' then
        first_input := btrim(p_answers #>> '{candidate,first}');
        last_input := btrim(p_answers #>> '{candidate,last}');
        if jsonb_typeof(p_answers #> '{candidate,first}') is distinct from 'string'
          or jsonb_typeof(p_answers #> '{candidate,last}') is distinct from 'string'
          or char_length(first_input) not between 1 and 80
          or char_length(last_input) not between 1 and 80
          or char_length(first_input)+char_length(last_input)>159
          or (first_input || last_input) ~ '[[:cntrl:]0-9<>@/]' then
          return jsonb_build_object('status','name_required');
        end if;
      elsif invitation.candidate_name_required then
        return jsonb_build_object('status','name_required');
      end if;
    end if;
    bank:=case when invitation.started_at is null then public.sks_exam_draw()
               else public.sks_exam_draw_attempt(invitation.questions, invitation.attempt_no+1) end;
    if coalesce(jsonb_array_length(bank),0)<>30 then return jsonb_build_object('status','unavailable'); end if;
    update public.sks_exam_invitations i set
      candidate_first=coalesce(i.candidate_first,first_input),
      candidate_last=coalesce(i.candidate_last,last_input),
      past_results=case when i.finished_at is null then i.past_results else
        i.past_results || jsonb_build_array(jsonb_build_object('attempt_no',i.attempt_no,
          'started_at',i.started_at,'finished_at',i.finished_at,'score',i.correct_count)) end,
      attempt_no=case when i.finished_at is null then 1 else i.attempt_no+1 end,
      started_at=clock_timestamp(),questions=bank,answers='{}'::jsonb,answer_revision=0,
      finished_at=null,correct_count=null,editor_id=gen_random_uuid()
    where i.id=p_id returning * into invitation;
    did_start:=true;
  elsif p_action='start' and invitation.finished_at is null then
    -- A stale button cannot take the editor away from the tab that just started.
    return jsonb_build_object('status','reopened');
  end if;

  deadline := invitation.started_at + interval '45 minutes';
  if invitation.finished_at is null then
    moment := clock_timestamp();
    if moment >= deadline then
      perform public.sks_finish_exam_attempt(p_id, moment);
    elsif did_start then
      null;
    elsif p_action='open' then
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
    next_at:=public.sks_exam_retry_at(invitation.finished_at,invitation.correct_count,invitation.attempt_no);
    return jsonb_build_object('status','finished','score',invitation.correct_count,
      'total',30,'passed',invitation.correct_count>=21,'attempt_no',invitation.attempt_no,
      'finished_at',invitation.finished_at,'past_results',invitation.past_results,
      'retry_at',next_at,'can_retry',coalesce(clock_timestamp()>=next_at,false),
      'study',(select material from public.sks_exam_study where singleton));
  end if;
  if p_action in ('open', 'start') then
    return jsonb_build_object('status', 'active', 'attempt_no', invitation.attempt_no, 'answers', invitation.answers,
      'revision', invitation.answer_revision, 'editor_id', invitation.editor_id,
      'server_time', clock_timestamp(), 'deadline', deadline,
      'questions', (select jsonb_agg(question.value - 'correct_choice' order by question.question_number)
        from jsonb_array_elements(invitation.questions) with ordinality as question(value, question_number)));
  end if;
  return jsonb_build_object('status', 'active', 'attempt_no', invitation.attempt_no, 'revision', invitation.answer_revision,
    'server_time', clock_timestamp(), 'deadline', deadline);
end;
$function$;

CREATE OR REPLACE FUNCTION public.portal_admin_exam_overview(p_email text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare owner_email text:=public.sks_exam_admin_email(); cfg public.sks_exam_control%rowtype; expired uuid;
begin
  select * into strict cfg from public.sks_exam_control;
  -- A closed pilot works without a scheduled mail/expiry worker.
  if cfg.mode='pilot' then
    for expired in select i.id from public.sks_exam_invitations i
      where i.pilot and i.invited_by=auth.uid() and lower(i.candidate_email)=owner_email
        and i.finished_at is null and i.started_at <= clock_timestamp()-interval '45 minutes'
      for update skip locked
    loop
      perform public.sks_finish_exam_attempt(expired,clock_timestamp());
    end loop;
  end if;
  return jsonb_build_object('mode',cfg.mode,'owner',owner_email,'mail_enabled',cfg.mail_enabled,
    'worker_ready',coalesce(cfg.worker_seen_at > now()-interval '5 minutes',false),
    'questions',(select count(*) from public.sks_exam_questions where active),
    'items',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from (
      select i.id,i.candidate_email,i.candidate_first,i.candidate_last,i.licence_years,i.created_at,i.started_at,i.finished_at,i.correct_count,i.source,i.pilot,
        i.attempt_no,i.past_results,
        public.sks_exam_retry_at(i.finished_at,i.correct_count,i.attempt_no) as retry_at,
        coalesce(clock_timestamp()>=public.sks_exam_retry_at(i.finished_at,i.correct_count,i.attempt_no),false) as can_retry,
        m.status as mail_status,m.created_at as mailed_at,
        case
          when m.status='bounced' then 'Serwer odbiorcy odrzucił wiadomość. Sprawdź adres kandydata.'
          when m.status='suppressed' then 'Resend wstrzymał wysyłkę na ten adres. Sprawdź listę blokad w Resend.'
          when m.status='review' and m.last_error='retry_window_expired' then 'Minął czas automatycznych ponowień. Sprawdź w Resend, czy wiadomość dotarła.'
          when m.status='review' then 'Brak pewności, czy Resend przyjął wiadomość. Sprawdź historię przed ponowieniem.'
          when m.status='pending' and m.last_error is not null then 'Przejściowy problem z wysyłką. System ponowi próbę automatycznie.'
          when m.status='failed' then case
            when m.last_error='validation_error_test_domain' then 'Wysyłka z testowej domeny resend.dev była możliwa tylko do właściciela konta. Przed ponowieniem zweryfikuj domenę w Resend i zmień nadawcę.'
            when m.last_error='validation_error_unverified_domain' then 'Resend nie potwierdził domeny nadawcy. Sprawdź rekordy DNS i status domeny.'
            when m.last_error in ('missing_api_key','invalid_api_key','restricted_api_key','suspended_api_key','invalid_permission','resend_http_401') then 'Resend odmówił dostępu. Sprawdź klucz API i jego uprawnienia do wysyłki.'
            when m.last_error in ('daily_quota_exceeded','monthly_quota_exceeded') then 'Wyczerpano limit wysyłki w Resend. Sprawdź dostępny limit przed ponowieniem.'
            when m.last_error in ('invalid_from_address','invalid_sender') then 'Resend odrzucił adres nadawcy. Sprawdź jego format i domenę.'
            when m.last_error in ('invalid_to_address','invalid_recipient') then 'Resend odrzucił adres odbiorcy. Sprawdź adres kandydata.'
            when m.last_error='validation_error' then 'Resend odrzucił dane wiadomości. Sprawdź nadawcę, adres odbiorcy i szczegóły w logach Resend.'
            else 'Sprawdź szczegóły w logach Resend przed ponowieniem wysyłki.'
          end
        end as mail_error_pl,
        (select count(*) from public.sks_exam_payment_review x where x.invitation_id=i.id and x.resolved_at is null) as conflicts
      from public.sks_exam_invitations i left join lateral
        (select status,created_at,last_error from public.sks_exam_email_jobs j where j.invitation_id=i.id order by created_at desc,id desc limit 1) m on true
      where (strpos(lower(i.candidate_email),lower(btrim(coalesce(p_email,''))))>0
        or strpos(lower(i.candidate_first || ' ' || i.candidate_last),lower(btrim(coalesce(p_email,''))))>0)
        and (not i.pilot or (i.invited_by=auth.uid() and lower(i.candidate_email)=owner_email))
      order by i.created_at desc,i.id desc limit 100
    ) r),'[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION public.portal_admin_instructor_desk()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare admin_email text:=public.sks_exam_admin_email(); cfg public.sks_exam_control%rowtype;
begin
  select * into strict cfg from public.sks_exam_control;
  return jsonb_build_object('mode',cfg.mode,'enabled',cfg.mode in ('live','manual') and cfg.mail_enabled,
    'profiles',coalesce((select jsonb_agg(jsonb_build_object(
       'instructor_id',i.instructor_id,'created_at',i.created_at,'first',i.given_name,'last',i.family_name,'contact',i.contact_email,
       'display_name',i.display_name,'email',u.email,'stamp',i.updated_at,'valid_until',i.valid_until,'enabled',i.enabled,
       'status',case when not i.enabled then 'inactive' when i.valid_until is null then 'pending'
         when i.valid_until<(now() at time zone 'Europe/Warsaw')::date then 'expired' else 'active' end)
       order by i.created_at desc) from public.instructor_access i join auth.users u on u.id=i.user_id),'[]'::jsonb),
    'cases',coalesce((select jsonb_agg(to_jsonb(c) order by c.finished_at desc) from (
      select e.id,e.candidate_email as email,e.candidate_first,e.candidate_last,e.finished_at,e.correct_count as score,
        e.licence_years as years,e.source,e.attempt_no,
        coalesce(pr.kind,'waiting') as proof_kind, pr.revision as proof_revision, pr.changed_at as proof_at,
        pr.reason as proof_reason, coalesce(cardinality(pr.pages),0) as proof_count,
        case when d.state='sending' and d.changed_at<=now()-interval '2 minutes' then 'retry'
             else coalesce(d.state,'pending') end as state,
        exists(select 1 from public.sks_exam_payment_review r where r.invitation_id=e.id and r.resolved_at is null) as conflict,
        a.instructor_id as account, u.email_confirmed_at is not null as confirmed,
        exists(select 1 from public.portal_admins p where p.user_id=u.id) as protected,
        public.sks_instructor_version(u.id,a.updated_at,u.email_confirmed_at is not null) as version,
        d.given_name as draft_first,d.family_name as draft_last
      from public.sks_exam_invitations e left join public.sks_instructor_decisions d on d.exam_id=e.id
      left join sks_private.exam_proof pr on pr.exam_id=e.id
      left join auth.users u on lower(u.email)=lower(btrim(e.candidate_email))
      left join public.instructor_access a on a.user_id=u.id
      where not e.pilot and e.finished_at is not null and e.correct_count>=21
        and d.state is distinct from 'approved' and cfg.mode in ('manual','live')
    ) c),'[]'::jsonb));
end $function$;

-- Preserve the existing permissions, with explicit restrictions on the service-only RPC.
revoke all on function public.sks_exam_operation(uuid,boolean,text,jsonb,integer,uuid) from public, anon, authenticated;
grant execute on function public.sks_exam_operation(uuid,boolean,text,jsonb,integer,uuid) to service_role;
revoke all on function public.portal_admin_exam_overview(text),public.portal_admin_instructor_desk() from public, anon;
grant execute on function public.portal_admin_exam_overview(text),public.portal_admin_instructor_desk() to authenticated;
