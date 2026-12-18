-- After 014. Keep the existing admin-only desk and its public API.
-- The kind is separate so a custom label cannot impersonate a preset in filters.
set local lock_timeout = '4s';
set local statement_timeout = '25s';

create or replace function public.portal_admin_credential_desk() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare desk jsonb:=public.portal_admin_instructor_desk(); rows_json jsonb;
begin
  perform public.sks_exam_admin_email();
  select coalesce(jsonb_agg(r.item || jsonb_build_object(
      'code',replace(c.code::text,'-',''),'status',coalesce(c.restriction,r.item->>'status'),
      'qualification',coalesce(q.custom_label,q.kind), 'qualification_kind',q.kind,
      'protected',p.user_id is not null) order by r.n),'[]'::jsonb)
    into rows_json
    from jsonb_array_elements(desk->'profiles') with ordinality as r(item,n)
    join public.instructor_access i on i.instructor_id=(r.item->>'instructor_id')
    left join public.sks_credentials c using(user_id)
    left join public.sks_instructor_qualifications q using(user_id)
    left join public.portal_admins p using(user_id);
  return jsonb_set(desk,'{profiles}',rows_json);
end $$;

-- Admin correction is independent of name, access, licensing and credential status.
-- Instructors save their own row via RLS. Only a confirmed administrator may use this path.
create schema if not exists sks_private;
revoke all on schema sks_private from public, anon;
grant usage on schema sks_private to authenticated;

create function sks_private.admin_set_qualification(
  p_id text, p_stamp timestamptz, p_previous jsonb, p_kind text, p_custom_label text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  target uuid;
  previous jsonb;
  saved public.sks_instructor_qualifications%rowtype;
begin
  perform public.sks_exam_admin_email();
  select user_id into target from public.instructor_access
    where instructor_id=p_id and updated_at=p_stamp for update;
  if not found then return '{"status":"stale"}'; end if;

  select jsonb_build_object('kind',kind,'custom_label',custom_label) into previous
    from public.sks_instructor_qualifications where user_id=target for update;
  if previous is distinct from p_previous then return '{"status":"stale"}'; end if;

  if p_kind is null then
    if p_custom_label is not null then return '{"status":"invalid"}'; end if;
    delete from public.sks_instructor_qualifications where user_id=target;
  elsif previous is null then
    insert into public.sks_instructor_qualifications(user_id,kind,custom_label)
      values(target,p_kind,p_custom_label) on conflict (user_id) do nothing returning * into saved;
    if not found then return '{"status":"stale"}'; end if;
  else
    update public.sks_instructor_qualifications set kind=p_kind, custom_label=p_custom_label
      where user_id=target returning * into saved;
  end if;
  insert into public.sks_instructor_events(actor,event,instructor_id)
    values(auth.uid(),'qualification',p_id);
  return jsonb_build_object('status','saved','kind',saved.kind,'custom_label',saved.custom_label);
exception when check_violation then
  return '{"status":"invalid"}';
end $$;
revoke all on function sks_private.admin_set_qualification(text,timestamptz,jsonb,text,text)
  from public,anon,authenticated;
grant execute on function sks_private.admin_set_qualification(text,timestamptz,jsonb,text,text)
  to authenticated;

create function public.portal_admin_set_qualification(
  p_id text, p_stamp timestamptz, p_previous jsonb, p_kind text, p_custom_label text
) returns jsonb language sql security invoker set search_path='' as $$
  select sks_private.admin_set_qualification(p_id,p_stamp,p_previous,p_kind,p_custom_label)
$$;
revoke all on function public.portal_admin_set_qualification(text,timestamptz,jsonb,text,text)
  from public,anon,authenticated;
grant execute on function public.portal_admin_set_qualification(text,timestamptz,jsonb,text,text)
  to authenticated;
notify pgrst, 'reload schema';
