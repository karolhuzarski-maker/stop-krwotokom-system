-- Post-exam evidence. No changes to payments, test grading, email delivery or licence periods.
set local lock_timeout='4s';
create table sks_private.exam_proof(
  exam_id uuid primary key references public.sks_exam_invitations(id) on delete cascade,
  revision uuid not null default gen_random_uuid(),
  kind text not null check(kind in ('attached','external','correction')),
  pages text[] not null default '{}',
  changed_at timestamptz not null default clock_timestamp(),
  reason text check(reason in ('unreadable','incomplete','private','different','contact','expired')),
  check((kind='attached' and cardinality(pages) between 1 and 4) or (kind<>'attached' and cardinality(pages)=0)),
  check((kind='correction')=(reason is not null))
);
alter table sks_private.exam_proof enable row level security;
revoke all on sks_private.exam_proof from public,anon,authenticated,service_role;
create index exam_proof_expiry on sks_private.exam_proof(changed_at) where kind='attached';

-- Only the isolated edge endpoint may call this entry. The candidate cannot read stored images.
create function sks_private.submit_exam_proof(p_id uuid,p_verified boolean,p_action text,p_revision uuid,p_pages text[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  e public.sks_exam_invitations%rowtype;
  d public.sks_instructor_decisions%rowtype;
  item sks_private.exam_proof%rowtype;
  page text;
  deny constant jsonb:='{"status":"invalid"}';
begin
  if p_action is null or p_action not in ('status','attached','external') then return deny; end if;
  select * into e from public.sks_exam_invitations where id=p_id for update;
  if not found or e.pilot or e.finished_at is null or coalesce(e.correct_count,0)<21
     or (e.source='stripe' and coalesce(e.stripe_session_id,'') !~ '^cs_live_') then return deny; end if;
  if e.locked_until>clock_timestamp() then return '{"status":"locked"}'; end if;
  if p_verified is distinct from true then
    update public.sks_exam_invitations set failed_codes=case when failed_codes>=7 then 0 else failed_codes+1 end,
      locked_until=case when failed_codes>=7 then clock_timestamp()+interval '15 minutes' else null end
      where id=e.id;
    return deny;
  end if;
  if e.failed_codes>0 or e.locked_until is not null then
    update public.sks_exam_invitations set failed_codes=0,locked_until=null where id=e.id;
  end if;
  select * into d from public.sks_instructor_decisions where exam_id=e.id;
  if d.state in ('approved','declined') then return jsonb_build_object('status',d.state); end if;
  if d.state='sending' and d.changed_at>now()-interval '2 minutes' then return '{"status":"processing"}'; end if;
  if not exists(select from public.sks_exam_control where mode in ('live','manual')) then return '{"status":"paused"}'; end if;
  select * into item from sks_private.exam_proof where exam_id=e.id for update;
  if item.kind='attached' and item.changed_at<=now()-interval '30 days' then
    update sks_private.exam_proof set kind='correction',pages='{}',reason='expired',
      changed_at=clock_timestamp(),revision=gen_random_uuid() where exam_id=e.id returning * into item;
  end if;
  if p_action<>'status' then
    if item.revision is distinct from p_revision or item.kind='attached' or
      (item.kind='external' and p_action<>'attached') then return '{"status":"stale"}'; end if;
    if p_pages is null or (p_action='external' and cardinality(p_pages)<>0) then return deny; end if;
    if p_action='attached' then
      if cardinality(p_pages) not between 1 and 4 or array_ndims(p_pages)<>1 or
         length(array_to_string(p_pages,''))>3200000 then return deny; end if;
      foreach page in array p_pages loop
        if page is null or length(page) not between 300 and 1600000 or left(page,4)<>'/9j/' then return deny; end if;
      end loop;
    end if;
    insert into sks_private.exam_proof(exam_id,kind,pages) values(e.id,p_action,p_pages)
      on conflict (exam_id) do update set kind=excluded.kind, pages=excluded.pages, reason=null,
        changed_at=clock_timestamp(), revision=gen_random_uuid() returning * into item;
  end if;
  return jsonb_build_object('status',coalesce(item.kind,'waiting'),'revision',item.revision,
    'count',coalesce(cardinality(item.pages),0),'reason',item.reason,'at',item.changed_at);
end $$;
revoke all on function sks_private.submit_exam_proof(uuid,boolean,text,uuid,text[]) from public,anon,authenticated;
grant usage on schema sks_private to service_role;
grant execute on function sks_private.submit_exam_proof(uuid,boolean,text,uuid,text[]) to service_role;
create function public.sks_submit_exam_proof(p_id uuid,p_verified boolean,p_action text,p_revision uuid,p_pages text[])
returns jsonb language sql security invoker set search_path='' as $$
 select sks_private.submit_exam_proof(p_id,p_verified,p_action,p_revision,p_pages)
$$;
revoke all on function public.sks_submit_exam_proof(uuid,boolean,text,uuid,text[]) from public,anon,authenticated;
grant execute on function public.sks_submit_exam_proof(uuid,boolean,text,uuid,text[]) to service_role;

-- Retrieve only a single selected file, on demand, after the same admin check as the desk.
create function sks_private.review_exam_proof(p_id uuid,p_revision uuid,p_action text,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  admin_email text:=public.sks_exam_admin_email();
  item sks_private.exam_proof%rowtype;
begin
  perform 1 from public.sks_exam_invitations where id=p_id and not pilot and finished_at is not null
    and correct_count>=21 for update;
  if not found or exists(select from public.sks_instructor_decisions where exam_id=p_id and
    (state in ('approved','declined') or (state='sending' and changed_at>now()-interval '2 minutes')))
    then return '{"status":"stale"}'; end if;
  select * into item from sks_private.exam_proof where exam_id=p_id for update;
  if not found or item.revision is distinct from p_revision then return '{"status":"stale"}'; end if;
  if p_action='read' and item.kind='attached' and item.changed_at>now()-interval '30 days' then
    insert into public.sks_instructor_events(actor,event,exam_id) values(auth.uid(),'proof_read',p_id);
    return jsonb_build_object('status','ready','pages',item.pages);
  elsif p_action='correct' and item.kind in ('attached','external') and
     p_reason in ('unreadable','incomplete','private','different','contact') then
    update sks_private.exam_proof set pages='{}',kind='correction',reason=p_reason,
      changed_at=clock_timestamp(),revision=gen_random_uuid() where exam_id=p_id;
    insert into public.sks_instructor_events(actor,event,exam_id) values(auth.uid(),'proof_return',p_id);
    return '{"status":"saved"}';
  end if;
  return '{"status":"stale"}';
end $$;
revoke all on function sks_private.review_exam_proof(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function sks_private.review_exam_proof(uuid,uuid,text,text) to authenticated;
create function public.portal_admin_exam_proof(p_id uuid,p_revision uuid,p_action text,p_reason text)
returns jsonb language sql security invoker set search_path='' as $$
 select sks_private.review_exam_proof(p_id,p_revision,p_action,p_reason)
$$;
revoke all on function public.portal_admin_exam_proof(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.portal_admin_exam_proof(uuid,uuid,text,text) to authenticated;

-- Terminal decisions erase the copy in the live database. Restoring a case cannot resurrect a scan.
create function sks_private.clear_exam_proof() returns trigger language plpgsql security definer set search_path='' as $$
declare method text;
begin
  delete from sks_private.exam_proof where exam_id=new.exam_id returning kind into method;
  insert into public.sks_instructor_events(actor,event,exam_id)
    values(new.actor,'proof_'||new.state||'_'||coalesce(method,'waiting'),new.exam_id);
  return new;
end $$;
revoke all on function sks_private.clear_exam_proof() from public,anon,authenticated;
create trigger sks_proof_finish after insert or update of state on public.sks_instructor_decisions
  for each row when (new.state in ('approved','declined')) execute function sks_private.clear_exam_proof();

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
      select e.id,e.candidate_email as email,e.finished_at,e.correct_count as score,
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
end $function$
;

CREATE OR REPLACE FUNCTION public.portal_admin_instructor_decision(p_exam uuid, p_action text, p_email text, p_first text, p_last text, p_version text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare admin_email text:=public.sks_exam_admin_email(); cfg public.sks_exam_control%rowtype;
  e public.sks_exam_invitations%rowtype; d public.sks_instructor_decisions%rowtype;
  addr text; f text; l text; ticket_id uuid:=gen_random_uuid(); uid_target uuid;
  confirmed boolean; modified timestamptz; number_id text; proof_rev uuid;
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
  -- Bind the operator's choice to the version shown in the desk. A recent upload
  -- or a request for correction must never be overlooked in a stale tab.
  select revision into proof_rev from sks_private.exam_proof where exam_id=e.id;
  if p_action <> 'restore' and nullif(split_part(p_version,'|',2),'') is distinct from proof_rev::text
    then return '{"status":"stale"}'; end if;
  p_version:=split_part(p_version,'|',1);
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
end $function$
;

select cron.schedule('sks-expire-exam-proof','17 * * * *',$task$
 update sks_private.exam_proof set pages='{}',kind='correction',reason='expired',changed_at=clock_timestamp(),
   revision=gen_random_uuid() where kind='attached' and changed_at<=now()-interval '30 days'
$task$);
notify pgrst,'reload schema';
