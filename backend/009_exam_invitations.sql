-- Run once after 008. Default: only the verified administrator, no delivery.
begin;
create table public.sks_exam_control (
  singleton boolean primary key default true check(singleton),
  mode text not null default 'pilot' check(mode in ('off','pilot','manual','live')),
  mail_enabled boolean not null default false,
  worker_seen_at timestamptz
);
alter table public.sks_exam_control enable row level security;
revoke all on public.sks_exam_control from public,anon,authenticated;
insert into public.sks_exam_control default values;

alter table public.sks_exam_invitations
  alter column stripe_session_id drop not null,
  add column source text not null default 'stripe' check(source in ('stripe','transfer','cash','waiver')),
  add column manual_request uuid unique,
  add column invited_by uuid,
  add column pilot boolean not null default false,
  add constraint sks_exam_source_check check (
   (source='stripe' and stripe_session_id is not null and manual_request is null)
   or (source<>'stripe' and stripe_session_id is null and manual_request is not null and invited_by is not null));
create index sks_exam_open_email on public.sks_exam_invitations(lower(btrim(candidate_email)),pilot)
  where finished_at is null;

-- Preserve a second, distinct paid Checkout for reconciliation without creating a second open attempt.
create table public.sks_exam_payment_review (
  stripe_session_id text primary key, invitation_id uuid not null references public.sks_exam_invitations(id),
  years integer not null check(years in (1,3)), created_at timestamptz not null default now(), resolved_at timestamptz
);
alter table public.sks_exam_payment_review enable row level security;
revoke all on public.sks_exam_payment_review from public,anon,authenticated;

create function public.sks_exam_admin_email() returns text
language plpgsql stable security definer set search_path='' as $$
declare address text;
begin
  if auth.uid() is null or public.portal_is_admin() is distinct from true then
    raise exception 'Tylko Centrala SKS' using errcode='42501';
  end if;
  select lower(btrim(u.email)) into address from auth.users u
    where u.id=auth.uid() and u.email_confirmed_at is not null;
  if coalesce(address,'')='' then raise exception 'Potwierdź e-mail administratora' using errcode='42501'; end if;
  return address;
end $$;

create function public.portal_admin_exam_overview(p_email text default '') returns jsonb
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
        m.status as mail_status,m.created_at as mailed_at,
        (select count(*) from public.sks_exam_payment_review x where x.invitation_id=i.id and x.resolved_at is null) as conflicts
      from public.sks_exam_invitations i left join lateral
        (select status,created_at from public.sks_exam_email_jobs j where j.invitation_id=i.id order by created_at desc,id desc limit 1) m on true
      where strpos(lower(i.candidate_email),lower(btrim(coalesce(p_email,''))))>0
        and (not i.pilot or (i.invited_by=auth.uid() and lower(i.candidate_email)=owner_email))
      order by i.created_at desc,i.id desc limit 100
    ) r),'[]'::jsonb));
end $$;

create function public.portal_admin_create_exam_invitation(p_email text,p_years integer,p_source text,p_request uuid)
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
    where lower(btrim(candidate_email))=addr and finished_at is null and pilot=is_pilot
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

-- Admin-only local launch of an own pilot. The normal candidate route always requires its code.
create function public.portal_admin_pilot_attempt(p_id uuid,p_action text,p_answers jsonb,p_revision integer,p_editor_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_email text:=public.sks_exam_admin_email();
begin
  if not exists (select 1 from public.sks_exam_control where mode='pilot') or not exists
    (select 1 from public.sks_exam_invitations i where i.id=p_id and i.pilot
       and i.invited_by=auth.uid() and lower(i.candidate_email)=owner_email)
    then raise exception 'Tylko własny pilotaż' using errcode='42501'; end if;
  if p_action is null or p_action not in ('open','start','status','submit','save')
    or jsonb_typeof(p_answers) is distinct from 'object' or octet_length(p_answers::text)>4096
    or p_revision is null or p_revision<0 then raise exception 'Nieprawidłowe dane'; end if;
  return public.sks_exam_operation(p_id,true,p_action,p_answers,p_revision,p_editor_id);
end $$;

create or replace function public.portal_admin_resend_exam_invitation(p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare owner_email text:=public.sks_exam_admin_email(); cfg public.sks_exam_control%rowtype;
  inv public.sks_exam_invitations%rowtype;
begin
  select * into strict cfg from public.sks_exam_control for share;
  select * into inv from public.sks_exam_invitations where id=p_id for update;
  if not found or inv.finished_at is not null or cfg.mode='off' or not cfg.mail_enabled
    or cfg.worker_seen_at is null or cfg.worker_seen_at<=now()-interval '5 minutes'
    or (inv.pilot is distinct from (cfg.mode='pilot'))
    or (inv.pilot and (inv.invited_by is distinct from auth.uid() or lower(inv.candidate_email)<>owner_email))
    or (inv.started_at is not null and inv.started_at+interval '45 minutes'<=clock_timestamp())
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
    where lower(btrim(candidate_email))=addr and finished_at is null and pilot=is_pilot order by created_at desc limit 1;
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
   where j.status in ('pending','sending') and j.available_at<=moment and i.finished_at is null
    and (i.started_at is null or i.started_at+interval '45 minutes'>moment)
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

revoke all on function public.sks_exam_admin_email(),public.portal_admin_exam_overview(text),
  public.portal_admin_create_exam_invitation(text,integer,text,uuid),public.portal_admin_pilot_attempt(uuid,text,jsonb,integer,uuid),
  public.portal_admin_resend_exam_invitation(uuid),public.sks_claim_exam_email(),
  public.sks_register_exam_invitation(text,text,integer) from public,anon,authenticated;
grant execute on function public.portal_admin_exam_overview(text),
  public.portal_admin_create_exam_invitation(text,integer,text,uuid),public.portal_admin_pilot_attempt(uuid,text,jsonb,integer,uuid),
  public.portal_admin_resend_exam_invitation(uuid) to authenticated;
grant execute on function public.sks_claim_exam_email(),public.sks_register_exam_invitation(text,text,integer) to service_role;
notify pgrst,'reload schema';
commit;
