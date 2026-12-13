-- 010. Retakes stay on the original invitation. Apply once, after 009.
begin;
set local lock_timeout='4s';
alter table public.sks_exam_invitations
  add column attempt_no smallint not null default 1 check(attempt_no between 1 and 3),
  add column past_results jsonb not null default '[]'::jsonb
    check(jsonb_typeof(past_results)='array' and jsonb_array_length(past_results)=attempt_no-1);
-- Optional course content is installed separately, outside the public repository.
create table public.sks_exam_study (
  singleton boolean primary key default true check(singleton),
  material jsonb not null check(jsonb_typeof(material)='object')
);
alter table public.sks_exam_study enable row level security;
revoke all on public.sks_exam_study from public,anon,authenticated;

create function public.sks_exam_retry_at(graded timestamptz, score integer, attempt integer)
returns timestamptz language sql stable strict set search_path='' as $$
  select case when score<21 and attempt=1 then graded
              when score<21 and attempt=2 then graded + interval '168 hours' end;
$$;
revoke all on function public.sks_exam_retry_at(timestamptz,integer,integer) from public,anon,authenticated;

-- Generate a new private key for each attempt, keeping option and key order together.
create function public.sks_exam_draw() returns jsonb language sql volatile set search_path='' as $$
  with picked as materialized (
    select id,prompt,choices,correct_choice,random() as seq
    from public.sks_exam_questions where active order by seq limit 30
  )
  select jsonb_agg(jsonb_build_object('id',p.id::text,'prompt',p.prompt,
         'choices',options.choices,'correct_choice',options.answer) order by p.seq)
  from picked p cross join lateral (
    select jsonb_agg(m.label order by m.pos) as choices,
           max(m.pos) filter (where m.original=p.correct_choice) as answer
    from (select opt.label,opt.original,row_number() over(order by random()) as pos
          from unnest(p.choices) with ordinality as opt(label,original)) m
  ) options;
$$;
revoke all on function public.sks_exam_draw() from public,anon,authenticated;

create or replace function public.sks_exam_operation(
  p_id uuid, p_code_verified boolean, p_action text, p_answers jsonb, p_revision integer, p_editor_id uuid
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  invitation public.sks_exam_invitations%rowtype;
  moment timestamptz;
  deadline timestamptz;
  bank jsonb;
  next_at timestamptz;
  did_start boolean:=false;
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
    bank:=public.sks_exam_draw();
    if coalesce(jsonb_array_length(bank),0)<>30 then return jsonb_build_object('status','unavailable'); end if;
    update public.sks_exam_invitations i set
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
$$;

create or replace function public.portal_admin_exam_overview(p_email text default '') returns jsonb
language plpgsql security definer set search_path='' as $$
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
      select i.id,i.candidate_email,i.licence_years,i.created_at,i.started_at,i.finished_at,i.correct_count,i.source,i.pilot,
        i.attempt_no,i.past_results,
        public.sks_exam_retry_at(i.finished_at,i.correct_count,i.attempt_no) as retry_at,
        coalesce(clock_timestamp()>=public.sks_exam_retry_at(i.finished_at,i.correct_count,i.attempt_no),false) as can_retry,
        m.status as mail_status,m.created_at as mailed_at,
        (select count(*) from public.sks_exam_payment_review x where x.invitation_id=i.id and x.resolved_at is null) as conflicts
      from public.sks_exam_invitations i left join lateral
        (select status,created_at from public.sks_exam_email_jobs j where j.invitation_id=i.id order by created_at desc,id desc limit 1) m on true
      where strpos(lower(i.candidate_email),lower(btrim(coalesce(p_email,''))))>0
        and (not i.pilot or (i.invited_by=auth.uid() and lower(i.candidate_email)=owner_email))
      order by i.created_at desc,i.id desc limit 100
    ) r),'[]'::jsonb));
end $$;

create or replace function public.portal_admin_create_exam_invitation(p_email text,p_years integer,p_source text,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_email text:=public.sks_exam_admin_email(); addr text:=lower(btrim(p_email));
  cfg public.sks_exam_control%rowtype; invite_id uuid; is_pilot boolean; send_now boolean;
begin
  select * into strict cfg from public.sks_exam_control for share;
  is_pilot:=cfg.mode='pilot';
  if cfg.mode='off' or (is_pilot and addr is distinct from owner_email) then raise exception 'Nieaktywny adres' using errcode='42501'; end if;
  if addr is null or length(addr)>254 or addr !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+\.[^[:space:]@,;<>]+$'
    or p_years is null or p_years not in (1,3) or p_request is null
    or p_source is null or p_source not in ('transfer','cash','waiver') then raise exception 'Nieprawidłowe dane'; end if;
  perform pg_advisory_xact_lock(hashtextextended(addr, 409));
  select id into invite_id from public.sks_exam_invitations where manual_request=p_request and invited_by=auth.uid();
  if found then return jsonb_build_object('status','repeat','id',invite_id); end if;
  select id into invite_id from public.sks_exam_invitations
    where lower(btrim(candidate_email))=addr and pilot=is_pilot
      and (finished_at is null or public.sks_exam_retry_at(finished_at,correct_count,attempt_no) is not null)
    order by created_at desc limit 1;
  if found then return jsonb_build_object('status','exists','id',invite_id); end if;
  if (select count(*) from public.sks_exam_questions where active)<30 then return '{"status":"questions"}'::jsonb; end if;
  send_now:=cfg.mail_enabled and coalesce(cfg.worker_seen_at>now()-interval '5 minutes',false);
  if not send_now and not is_pilot then return '{"status":"mail_unavailable"}'::jsonb; end if;
  insert into public.sks_exam_invitations(candidate_email,licence_years,source,manual_request,invited_by,pilot)
    values(addr,p_years,p_source,p_request,auth.uid(),is_pilot) returning id into invite_id;
  if send_now then insert into public.sks_exam_email_jobs(invitation_id,initial) values(invite_id,true); end if;
  return jsonb_build_object('status',case when send_now then 'queued' else 'pilot' end,'id',invite_id);
end $$;

create or replace function public.portal_admin_resend_exam_invitation(p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare owner_email text:=public.sks_exam_admin_email(); cfg public.sks_exam_control%rowtype;
  inv public.sks_exam_invitations%rowtype;
begin
  select * into strict cfg from public.sks_exam_control for share;
  select * into inv from public.sks_exam_invitations where id=p_id for update;
  if not found or (inv.finished_at is not null and
      public.sks_exam_retry_at(inv.finished_at,inv.correct_count,inv.attempt_no) is null) or cfg.mode='off' or not cfg.mail_enabled
    or cfg.worker_seen_at is null or cfg.worker_seen_at<=now()-interval '5 minutes'
    or (inv.pilot is distinct from (cfg.mode='pilot'))
    or (inv.pilot and (inv.invited_by is distinct from auth.uid() or lower(inv.candidate_email)<>owner_email))
    or (inv.finished_at is null and inv.started_at is not null and inv.started_at+interval '45 minutes'<=clock_timestamp())
    or (select count(*) from public.sks_exam_questions where active)<30 then return false; end if;
  if exists (select 1 from public.sks_exam_email_jobs where invitation_id=p_id
      and (status in ('pending','sending') or created_at>clock_timestamp()-interval '1 minute'))
    then return false; end if;
  insert into public.sks_exam_email_jobs(invitation_id,initial) values(p_id,false);
  return true;
end $$;

create or replace function public.sks_register_exam_invitation(p_session text,p_email text,p_years integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare addr text:=lower(btrim(p_email)); cfg public.sks_exam_control%rowtype;
  invite_id uuid; is_pilot boolean;
begin
  select * into strict cfg from public.sks_exam_control for share;
  is_pilot:=cfg.mode='pilot';
  if addr is null or length(addr)>254 or addr !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+\.[^[:space:]@,;<>]+$'
    or p_years is null or p_years not in (1,3) or p_session is null or p_session !~ '^cs_(test|live)_[a-zA-Z0-9_]+$'
    then raise exception 'Nieprawidłowe dane Stripe'; end if;
  perform pg_advisory_xact_lock(hashtextextended(addr,409));
  select id into invite_id from public.sks_exam_invitations where stripe_session_id=p_session;
  if found then return jsonb_build_object('status','repeat','id',invite_id); end if;
  select invitation_id into invite_id from public.sks_exam_payment_review where stripe_session_id=p_session;
  if found then return jsonb_build_object('status','review','id',invite_id); end if;
  if not cfg.mail_enabled or cfg.mode not in ('live','pilot')
    or (cfg.mode='live' and p_session !~ '^cs_live_')
    or (is_pilot and (p_session !~ '^cs_test_' or not exists
      (select 1 from public.portal_admins a join auth.users u on u.id=a.user_id
         where u.email_confirmed_at is not null and lower(u.email)=addr)))
    or (select count(*) from public.sks_exam_questions where active)<30
    then raise exception 'Automatyczna rejestracja wyłączona'; end if;
  select id into invite_id from public.sks_exam_invitations
    where lower(btrim(candidate_email))=addr and pilot=is_pilot
      and (finished_at is null or public.sks_exam_retry_at(finished_at,correct_count,attempt_no) is not null) order by created_at desc limit 1;
  if found then
    insert into public.sks_exam_payment_review(stripe_session_id,invitation_id,years) values(p_session,invite_id,p_years);
    return jsonb_build_object('status','review','id',invite_id);
  end if;
  insert into public.sks_exam_invitations(stripe_session_id,candidate_email,licence_years,source,pilot,invited_by)
    values(p_session,addr,p_years,'stripe',is_pilot,case when is_pilot then (select user_id from public.portal_admins) end)
    returning id into invite_id;
  insert into public.sks_exam_email_jobs(invitation_id,initial) values(invite_id,true);
  return jsonb_build_object('status','queued','id',invite_id);
end $$;

create or replace function public.sks_claim_exam_email()
returns jsonb language plpgsql security definer set search_path='' as $$
declare moment timestamptz:=clock_timestamp(); job public.sks_exam_email_jobs%rowtype; cfg public.sks_exam_control%rowtype;
begin
  update public.sks_exam_control set worker_seen_at=moment where singleton returning * into strict cfg;
  if not cfg.mail_enabled or cfg.mode='off' then return null; end if;
  update public.sks_exam_email_jobs set status='review',last_error='retry_window_expired',claim_id=null
   where status in ('pending','sending') and available_at<=moment and first_attempt_at<=moment-interval '23 hours';
  select j.* into job from public.sks_exam_email_jobs j join public.sks_exam_invitations i on i.id=j.invitation_id
   where j.status in ('pending','sending') and j.available_at<=moment
    and ((i.finished_at is null and (i.started_at is null or i.started_at+interval '45 minutes'>moment))
      or (not j.initial and public.sks_exam_retry_at(i.finished_at,i.correct_count,i.attempt_no) is not null))
    and i.pilot=(cfg.mode='pilot') and (not i.pilot or exists (
      select 1 from public.portal_admins a join auth.users u on u.id=a.user_id
      where a.user_id=i.invited_by and lower(u.email)=lower(i.candidate_email) and u.email_confirmed_at is not null))
   order by j.available_at,j.id limit 1 for update of j skip locked;
  if not found then return null; end if;
  update public.sks_exam_email_jobs set status='sending',claim_id=gen_random_uuid(),attempts=attempts+1,
    available_at=moment+interval '1 minute',first_attempt_at=coalesce(first_attempt_at,moment)
   where id=job.id returning * into job;
  return (select jsonb_build_object('id',job.id,'claim_id',job.claim_id,'invitation_id',i.id,
    'email',i.candidate_email,'years',i.licence_years,'source',i.source,'pilot',i.pilot)
    from public.sks_exam_invitations i where i.id=job.invitation_id);
end $$;

-- Replacements retain the original grants. Fail closed if restrictions have drifted.
do $$
begin
  if has_function_privilege('authenticated','public.sks_exam_operation(uuid,boolean,text,jsonb,integer,uuid)','execute')
     or has_function_privilege('anon','public.portal_admin_pilot_attempt(uuid,text,jsonb,integer,uuid)','execute')
     or has_table_privilege('authenticated','public.sks_exam_study','select')
     or has_function_privilege('authenticated','public.sks_exam_draw()','execute')
     or has_table_privilege('anon','public.sks_exam_study','select')
    then raise exception 'Unexpected exam grants'; end if;
end $$;
notify pgrst,'reload schema';
commit;
