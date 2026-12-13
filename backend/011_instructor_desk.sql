-- After 001–010. No changes to existing licences, admin membership, mail or exam mode.
begin;
set local lock_timeout='4s';
alter table public.instructor_access
  add column given_name text,
  add column family_name text,
  add column contact_email text;
-- Contact corrections never redirect an invitation or change an Auth identity.
create table public.sks_instructor_decisions (
  exam_id uuid primary key references public.sks_exam_invitations(id),
  state text not null check (state in ('declined','sending','retry','approved')),
  actor uuid not null, changed_at timestamptz not null default clock_timestamp(),
  ticket uuid unique, expected text, target uuid, given_name text, family_name text,
  check ((state='sending')=(ticket is not null))
);
create table public.sks_instructor_events (
  id bigint generated always as identity primary key,
  happened_at timestamptz not null default clock_timestamp(),
  actor uuid not null, event text not null, exam_id uuid, instructor_id text
);
alter table public.sks_instructor_decisions enable row level security;
alter table public.sks_instructor_events enable row level security;
revoke all on public.sks_instructor_decisions, public.sks_instructor_events from public,anon,authenticated;
revoke all on sequence public.sks_instructor_events_id_seq from public,anon,authenticated;

create function public.sks_name_part(p_text text) returns text language plpgsql immutable set search_path='' as $$
declare cleaned text:=btrim(regexp_replace(coalesce(p_text,''),'[[:space:]]+',' ','g'));
begin
  if length(cleaned) not between 1 and 80 or cleaned ~ '[[:cntrl:]<>@/\\0-9]' or
    cleaned !~ '[[:alpha:]À-ž]' then raise exception 'invalid_name'; end if;
  return cleaned;
end $$;
revoke all on function public.sks_name_part(text) from public,anon,authenticated;

-- Optimistic version only. The version is never treated as proof of identity.
create function public.sks_instructor_version(p_user uuid,p_updated timestamptz,p_confirmed boolean)
returns text language sql stable set search_path='' as $$
  select case when p_user is null then 'new' else
    md5(p_user::text||':'||coalesce(extract(epoch from p_updated)::text,'')||':'||p_confirmed::text) end
$$;
revoke all on function public.sks_instructor_version(uuid,timestamptz,boolean) from public,anon,authenticated;

create function public.portal_admin_instructor_desk() returns jsonb
language plpgsql stable security definer set search_path='' as $$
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
      select e.id,e.candidate_email as email,e.finished_at,e.correct_count as score,
        e.licence_years as years,e.source,e.attempt_no,
        case when d.state='sending' and d.changed_at<=now()-interval '2 minutes' then 'retry'
             else coalesce(d.state,'pending') end as state,
        exists(select 1 from public.sks_exam_payment_review r where r.invitation_id=e.id and r.resolved_at is null) as conflict,
        a.instructor_id as account, u.email_confirmed_at is not null as confirmed,
        exists(select 1 from public.portal_admins p where p.user_id=u.id) as protected,
        public.sks_instructor_version(u.id,a.updated_at,u.email_confirmed_at is not null) as version,
        d.given_name as draft_first,d.family_name as draft_last
      from public.sks_exam_invitations e left join public.sks_instructor_decisions d on d.exam_id=e.id
      left join auth.users u on lower(u.email)=lower(btrim(e.candidate_email))
      left join public.instructor_access a on a.user_id=u.id
      where not e.pilot and e.finished_at is not null and e.correct_count>=21
        and d.state is distinct from 'approved' and cfg.mode in ('manual','live')
    ) c),'[]'::jsonb));
end $$;
revoke all on function public.portal_admin_instructor_desk() from public,anon,authenticated;
grant execute on function public.portal_admin_instructor_desk() to authenticated;

create function public.portal_admin_correct_instructor(p_id text,p_stamp timestamptz,p_first text,p_last text,p_contact text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare admin_email text:=public.sks_exam_admin_email(); f text:=public.sks_name_part(p_first);
  l text:=public.sks_name_part(p_last); contact text:=nullif(lower(btrim(p_contact)),'');
  profile public.instructor_access%rowtype;
begin
  if length(f||' '||l)>160 or (contact is not null and (length(contact)>254 or
    contact !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+\.[^[:space:]@,;<>]+$'))
    then raise exception 'invalid_details'; end if;
  select * into profile from public.instructor_access where instructor_id=p_id for update;
  if not found or p_stamp is null or profile.updated_at is distinct from p_stamp then return '{"status":"stale"}'; end if;
  if exists (select from public.sks_instructor_decisions d join public.sks_exam_invitations e on e.id=d.exam_id
     join auth.users u on lower(u.email)=lower(btrim(e.candidate_email))
     where u.id=profile.user_id and d.state='sending' and d.changed_at>now()-interval '2 minutes')
     then return '{"status":"busy"}'; end if;
  update public.instructor_access set given_name=f, family_name=l, display_name=f||' '||l, contact_email=contact
    where user_id=profile.user_id;
  insert into public.sks_instructor_events(actor,event,instructor_id) values(auth.uid(),'correct',p_id);
  return '{"status":"saved"}';
end $$;
revoke all on function public.portal_admin_correct_instructor(text,timestamptz,text,text,text) from public,anon,authenticated;
grant execute on function public.portal_admin_correct_instructor(text,timestamptz,text,text,text) to authenticated;

-- Every action begins as the signed-in user. Only the server can complete an activation.
create function public.portal_admin_instructor_decision(p_exam uuid,p_action text,p_email text,p_first text,p_last text,p_version text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare admin_email text:=public.sks_exam_admin_email(); cfg public.sks_exam_control%rowtype;
  e public.sks_exam_invitations%rowtype; d public.sks_instructor_decisions%rowtype;
  addr text; f text; l text; ticket_id uuid:=gen_random_uuid(); uid_target uuid;
  confirmed boolean; modified timestamptz; number_id text;
begin
  select * into strict cfg from public.sks_exam_control for share;
  if cfg.mode not in ('manual','live') then return '{"status":"locked"}'; end if;
  select * into e from public.sks_exam_invitations where id=p_exam for update;
  if not found or e.pilot or e.finished_at is null or coalesce(e.correct_count,0)<21
    or (e.source='stripe' and (e.stripe_session_id is null or e.stripe_session_id !~ '^cs_live_'))
    then return '{"status":"ineligible"}'; end if;
  addr:=lower(btrim(e.candidate_email));
  if addr is distinct from lower(btrim(p_email)) or addr=admin_email then return '{"status":"mismatch"}'; end if;
  perform pg_advisory_xact_lock(hashtextextended(addr,409));
  select * into d from public.sks_instructor_decisions where exam_id=e.id for update;
  if d.state='approved' then return '{"status":"already"}'; end if;
  if d.state='sending' and d.changed_at>now()-interval '2 minutes' then return '{"status":"busy"}'; end if;
  if p_action in ('decline','restore') then
    if p_action='restore' and d.state='declined' then
      delete from public.sks_instructor_decisions where exam_id=e.id;
    elsif p_action='decline' and d.state is distinct from 'declined' then
      insert into public.sks_instructor_decisions(exam_id,state,actor) values(e.id,'declined',auth.uid())
      on conflict (exam_id) do update set state='declined',ticket=null,actor=auth.uid(),changed_at=clock_timestamp();
    else return '{"status":"stale"}'; end if;
    insert into public.sks_instructor_events(actor,event,exam_id) values(auth.uid(),p_action,e.id);
    return '{"status":"saved"}';
  end if;
  if not cfg.mail_enabled or d.state='declined' or p_action is null or p_action not in ('invite','activate')
    then return '{"status":"locked"}'; end if;
  if exists(select from public.sks_exam_payment_review where invitation_id=e.id and resolved_at is null)
    then return '{"status":"conflict"}'; end if;
  if exists(select from public.sks_instructor_decisions x join public.sks_exam_invitations v on v.id=x.exam_id
    where lower(btrim(v.candidate_email))=addr and x.state='sending' and x.changed_at>now()-interval '2 minutes')
    then return '{"status":"busy"}'; end if;
  f:=public.sks_name_part(p_first); l:=public.sks_name_part(p_last);
  if length(f||' '||l)>160 then raise exception 'invalid_name'; end if;
  select u.id,u.email_confirmed_at is not null,a.updated_at,a.instructor_id into uid_target,confirmed,modified,number_id
    from auth.users u left join public.instructor_access a on a.user_id=u.id where lower(u.email)=addr;
  if (uid_target is not null and number_id is null) or
    public.sks_instructor_version(uid_target,modified,confirmed) is distinct from p_version or
    (p_action='activate') is distinct from coalesce(confirmed,false) then return '{"status":"stale"}'; end if;
  if exists(select from public.portal_admins where user_id=uid_target) then return '{"status":"mismatch"}'; end if;
  insert into public.sks_instructor_decisions(exam_id,state,actor,ticket,expected,target,given_name,family_name)
    values(e.id,'sending',auth.uid(),ticket_id,p_version,uid_target,f,l)
    on conflict(exam_id) do update set state='sending',actor=auth.uid(),changed_at=clock_timestamp(),
      ticket=ticket_id,expected=p_version,target=uid_target,given_name=f,family_name=l;
  insert into public.sks_instructor_events(actor,event,exam_id) values(auth.uid(),p_action,e.id);
  return jsonb_build_object('status','reserved','ticket',ticket_id,'email',addr,'confirmed',coalesce(confirmed,false),'target',uid_target);
end $$;
revoke all on function public.portal_admin_instructor_decision(uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.portal_admin_instructor_decision(uuid,text,text,text,text,text) to authenticated;

-- A successful Auth response is necessary, but not sufficient. Re-check the exam, owner,
-- Auth user and profile under lock. A lost response can never extend a licence twice.
create function public.sks_finish_instructor(p_exam uuid,p_ticket uuid,p_user uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.sks_exam_invitations%rowtype; d public.sks_instructor_decisions%rowtype;
  cfg public.sks_exam_control%rowtype; rec public.instructor_access%rowtype;
  addr text; confirmed boolean; today date:=(now() at time zone 'Europe/Warsaw')::date;
  until_day date; result text:='retry';
begin
  select * into strict cfg from public.sks_exam_control for share;
  select * into strict e from public.sks_exam_invitations where id=p_exam for update;
  perform pg_advisory_xact_lock(hashtextextended(lower(btrim(e.candidate_email)),409));
  select * into d from public.sks_instructor_decisions where exam_id=e.id for update;
  if not found or d.state<>'sending' or p_ticket is null or d.ticket is distinct from p_ticket
    then return '{"status":"stale"}'; end if;
  if p_user is not null and cfg.mode in ('manual','live') and cfg.mail_enabled and not e.pilot
    and d.changed_at>now()-interval '2 minutes' and e.finished_at is not null and e.correct_count>=21
    and (d.target is null or d.target=p_user)
    and exists (select from public.portal_admins p join auth.users u on u.id=p.user_id
      where p.user_id=d.actor and u.email_confirmed_at is not null)
    and not exists (select from public.portal_admins where user_id=p_user)
    and not exists(select from public.sks_exam_payment_review where invitation_id=e.id and resolved_at is null)
  then
    select lower(u.email), u.email_confirmed_at is not null into addr,confirmed from auth.users u where u.id=p_user for share;
    select * into rec from public.instructor_access where user_id=p_user for update;
    if found and addr=lower(btrim(e.candidate_email))
      and ((d.expected='new' and rec.created_at>=d.changed_at and not rec.enabled and rec.valid_until is null and rec.display_name='')
        or (d.expected<>'new' and d.expected=public.sks_instructor_version(p_user,rec.updated_at,confirmed))) then
      until_day:=(greatest(today,rec.valid_until)+make_interval(years=>e.licence_years))::date;
      update public.instructor_access set given_name=d.given_name,family_name=d.family_name,
        display_name=d.given_name||' '||d.family_name,enabled=true,valid_until=until_day where user_id=p_user;
      result:='approved';
    end if;
  end if;
  update public.sks_instructor_decisions set state=result,ticket=null,expected=null,changed_at=clock_timestamp(),
    target=case when result='approved' then p_user else target end,
    given_name=case when result='retry' then given_name end,family_name=case when result='retry' then family_name end
    where exam_id=e.id;
  insert into public.sks_instructor_events(actor,event,exam_id,instructor_id)
    values(d.actor,result,e.id,case when result='approved' then rec.instructor_id end);
  return jsonb_build_object('status',result,'id',case when result='approved' then rec.instructor_id end,'until',until_day);
end $$;
revoke all on function public.sks_finish_instructor(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.sks_finish_instructor(uuid,uuid,uuid) to service_role;
do $$
begin
  if has_function_privilege('authenticated','public.sks_finish_instructor(uuid,uuid,uuid)','execute')
    or has_function_privilege('anon','public.portal_admin_instructor_desk()','execute')
    or has_function_privilege('anon','public.portal_admin_correct_instructor(text,timestamptz,text,text,text)','execute')
    or has_function_privilege('anon','public.portal_admin_instructor_decision(uuid,text,text,text,text,text)','execute')
    or has_table_privilege('authenticated','public.sks_instructor_decisions','select')
    or has_any_column_privilege('authenticated','public.instructor_access','update')
    then raise exception 'Unexpected permissions on instructor administration'; end if;
end $$;
notify pgrst,'reload schema';
commit;
