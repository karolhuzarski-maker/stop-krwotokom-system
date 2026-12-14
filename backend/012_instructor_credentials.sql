-- Run once after 011. No change to existing access, expiry, exam settings or mail.
begin;
set local lock_timeout='4s';
set local statement_timeout='25s';

-- One private, stable, non-sequential code per issued instructor identity.
create table public.sks_credentials (
  user_id uuid primary key references public.instructor_access(user_id) on delete cascade,
  code uuid not null default gen_random_uuid() unique,
  restriction text check (restriction in ('suspended','revoked')),
  issued_at timestamptz not null default now()
);
alter table public.sks_credentials enable row level security;
revoke all on public.sks_credentials from public,anon,authenticated;
alter table public.sks_instructor_events add column status_reason text;
create index sks_credential_audit_idx on public.sks_instructor_events (instructor_id,id desc)
  where status_reason is not null;

-- Prevent either a renewal or a second login flow from undoing a manual restriction.
create function public.sks_issue_credential() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.enabled then
    if exists(select from public.sks_credentials c where c.user_id=new.user_id and c.restriction is not null)
      then raise exception 'Credential on hold' using errcode='23514'; end if;
    if new.valid_until is not null and btrim(new.display_name)<>'' then
      insert into public.sks_credentials(user_id) values(new.user_id) on conflict(user_id) do nothing;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.sks_issue_credential() from public,anon,authenticated;
create trigger sks_issue_credential after insert or update of enabled,valid_until,display_name
  on public.instructor_access for each row execute function public.sks_issue_credential();

insert into public.sks_credentials(user_id)
  select user_id from public.instructor_access
  where enabled and valid_until is not null and btrim(display_name)<>''
  on conflict(user_id) do nothing;

create function public.sks_prevent_held_activation() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.state='sending' and exists(
    select from public.sks_credentials c where c.user_id=new.target and c.restriction is not null
  ) then raise exception 'Credential on hold' using errcode='23514'; end if;
  return new;
end $$;
revoke all on function public.sks_prevent_held_activation() from public,anon,authenticated;
create trigger sks_guard_activation before insert or update of state,target on public.sks_instructor_decisions
  for each row execute function public.sks_prevent_held_activation();

-- This is the only public operation. Exact lookup, with a fixed return shape and no private fields.
create function public.sks_verify_credential(p_code text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if p_code is null or length(p_code)<>32 or p_code !~ '^[0-9a-f]{32}$' then
    return '{"status":"unknown"}'; end if;
  select jsonb_build_object('instructor_id',i.instructor_id,'display_name',i.display_name,
    'valid_until',i.valid_until,'checked_at',statement_timestamp(),
    'status',case when c.restriction is not null or not i.enabled or i.valid_until is null then 'inactive'
      when i.valid_until<(now() at time zone 'Europe/Warsaw')::date then 'expired' else 'active' end)
    into result from public.sks_credentials c join public.instructor_access i using(user_id)
    where c.code=p_code::uuid and btrim(i.display_name)<>'';
  return coalesce(result,'{"status":"unknown"}'::jsonb);
end $$;
revoke all on function public.sks_verify_credential(text) from public,anon,authenticated;
grant execute on function public.sks_verify_credential(text) to anon,authenticated;

create function public.portal_my_credential() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('code',replace(c.code::text,'-',''),'instructor_id',i.instructor_id,
      'display_name',i.display_name,'valid_until',i.valid_until)
    from public.sks_credentials c join public.instructor_access i using(user_id)
    where c.user_id=auth.uid() and c.restriction is null and public.portal_has_access()
      and i.enabled and i.valid_until>=(now() at time zone 'Europe/Warsaw')::date and btrim(i.display_name)<>''
$$;
revoke all on function public.portal_my_credential() from public,anon,authenticated;
grant execute on function public.portal_my_credential() to authenticated;

-- Reuse the existing owner check, decision queue and profile versions.
create function public.portal_admin_credential_desk() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare desk jsonb:=public.portal_admin_instructor_desk(); rows_json jsonb;
begin
  perform public.sks_exam_admin_email();
  select coalesce(jsonb_agg(r.item || jsonb_build_object(
      'code',replace(c.code::text,'-',''),'status',coalesce(c.restriction,r.item->>'status'),
      'protected',p.user_id is not null) order by r.n),'[]'::jsonb)
    into rows_json
    from jsonb_array_elements(desk->'profiles') with ordinality as r(item,n)
    join public.instructor_access i on i.instructor_id=(r.item->>'instructor_id')
    left join public.sks_credentials c using(user_id)
    left join public.portal_admins p using(user_id);
  return jsonb_set(desk,'{profiles}',rows_json);
end $$;
revoke all on function public.portal_admin_credential_desk() from public,anon,authenticated;
grant execute on function public.portal_admin_credential_desk() to authenticated;

create function public.portal_admin_credential_history(p_id text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  perform public.sks_exam_admin_email();
  select coalesce(jsonb_agg(jsonb_build_object('event',e.event,'at',e.happened_at,'reason',e.status_reason)
       order by e.id desc),'[]'::jsonb) into result
    from public.sks_instructor_events e where e.instructor_id=p_id and e.status_reason is not null;
  return result;
end $$;
revoke all on function public.portal_admin_credential_history(text) from public,anon,authenticated;
grant execute on function public.portal_admin_credential_history(text) to authenticated;

create function public.portal_admin_set_credential(p_id text,p_stamp timestamptz,p_action text,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prof public.instructor_access%rowtype; addr text; hold text; target_hold text;
  reason text:=btrim(regexp_replace(coalesce(p_reason,''),'[[:space:]]+',' ','g'));
begin
  perform public.sks_exam_admin_email();
  if p_action is null or p_action not in ('suspend','revoke','resume') or
     length(reason) not between 4 and 300 or reason ~ '[[:cntrl:]]' then return '{"status":"invalid"}'; end if;
  select lower(btrim(u.email)) into addr from public.instructor_access i join auth.users u on u.id=i.user_id
    where i.instructor_id=p_id;
  if addr is null then return '{"status":"stale"}'; end if;
  perform pg_advisory_xact_lock(hashtextextended(addr,409));
  select * into prof from public.instructor_access where instructor_id=p_id for update;
  if not found or p_stamp is null or prof.updated_at is distinct from p_stamp then return '{"status":"stale"}'; end if;
  if prof.user_id=auth.uid() or exists(select from public.portal_admins where user_id=prof.user_id)
    then return '{"status":"protected"}'; end if;
  if exists(select from public.sks_instructor_decisions d where d.target=prof.user_id
        and d.state='sending' and d.changed_at>now()-interval '2 minutes')
    then return '{"status":"busy"}'; end if;
  select restriction into hold from public.sks_credentials where user_id=prof.user_id for update;
  if not found or prof.valid_until is null or btrim(prof.display_name)='' or
    (p_action='resume' and (hold is null or prof.enabled)) or
    (p_action='suspend' and (not prof.enabled or hold is not null)) or
    (p_action='revoke' and not prof.enabled and hold is distinct from 'suspended')
    then return '{"status":"invalid"}'; end if;
  target_hold:=case p_action when 'suspend' then 'suspended' when 'revoke' then 'revoked' end;
  update public.sks_credentials set restriction=target_hold where user_id=prof.user_id;
  update public.instructor_access set enabled=(target_hold is null) where user_id=prof.user_id;
  insert into public.sks_instructor_events(actor,event,instructor_id,status_reason)
    values(auth.uid(),p_action,p_id,reason);
  return '{"status":"saved"}';
end $$;
revoke all on function public.portal_admin_set_credential(text,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.portal_admin_set_credential(text,timestamptz,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
