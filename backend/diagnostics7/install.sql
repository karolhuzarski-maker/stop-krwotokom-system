-- SKS 7-day pilot. Read-only with respect to the portal and all existing business tables.
set local lock_timeout='2s';
set local statement_timeout='15s';
create schema sks_diag7;
revoke all on schema sks_diag7 from public,anon,authenticated,service_role;

create table sks_diag7.pilot(
 id boolean primary key default true check(id),began timestamptz not null,deadline timestamptz not null,
 stopped timestamptz,heartbeat timestamptz,full_check timestamptz,runs int not null default 0,
 faults int not null default 0,last_fault timestamptz,samples int not null default 0,meta jsonb not null default '{}',
 check(deadline=began+interval '168 hours'));
create table sks_diag7.probe(path text primary key,areas text[] not null,mime text not null,requested timestamptz,
 request_id bigint,checked timestamptz,ok boolean,code integer);
create table sks_diag7.item(seq bigint generated always as identity primary key,
 kind text not null check(kind in ('account','flow','service')),ref uuid,data jsonb not null,changed timestamptz not null,
 verified timestamptz not null,unique(kind,ref));
create table sks_diag7.incident(seq bigint not null,reason text not null,since timestamptz not null,
 confirmed timestamptz,cleared timestamptz,primary key(seq,reason,since));
create unique index diag7_one_open on sks_diag7.incident(seq,reason) where cleared is null;
create table sks_diag7.history(seq bigint not null,observed timestamptz not null,step text not null,primary key(seq,observed));
create table sks_diag7.notice(invitation uuid primary key,sent_state text not null check(sent_state in ('accepted','unknown','rejected')), observed timestamptz not null);
-- Public assets only. Fixed paths, no credentials or user input.
insert into sks_diag7.probe(path,areas,mime) values
 ('index.html','{pl,en,pdf,courses,materials}','text/html'),
 ('assets/js/app.js','{pl,en,courses,materials}','javascript'),
 ('assets/js/portal-auth.js','{pl,en,qr,pdf,courses,materials}','javascript'),
 ('assets/js/legitymacje.js','{pl,en,qr}','javascript'),
 ('assets/css/instructor-id.css','{pl,en}','text/css'),
 ('assets/images/legitymacja-instruktora-wzor.png','{pl}','image/png'),
 ('assets/images/legitymacja-instruktora-miedzynarodowa.png','{en}','image/png'),
 ('assets/images/id-en-digital-camo.svg','{en}','image/svg'),
 ('assets/vendor/qrcode-2.0.4.js','{qr}','javascript'),
 ('id.html','{qr}','text/html'),
 ('assets/js/weryfikacja.js','{qr}','javascript'),
 ('assets/js/certyfikaty.js','{pdf}','javascript'),
 ('assets/js/certyfikat-dokument.js','{pdf}','javascript'),
 ('assets/vendor/pdf-lib-1.17.1.min.js','{pdf}','javascript'),
 ('assets/vendor/participant-fields-a5.pdf','{pdf}','application/pdf'),
 ('assets/images/certyfikat-sks-uczestnika-ncage-2x-logo-centered.png','{pdf}','image/png'),
 ('assets/images/certyfikat-uczestnictwa-pbcs-en-ncage-gray.png','{pdf}','image/png'),
 ('assets/images/zakres-certyfikatu-en.svg','{pdf}','image/svg'),
 ('assets/images/zakres-certyfikatu-pl.svg','{pdf}','image/svg');

create function sks_diag7.probe_files(t timestamptz,cutoff timestamptz) returns void
language plpgsql security invoker set search_path='' as $fn$
declare x record; rid bigint;
begin
 update sks_diag7.probe p set ok=coalesce(r.status_code in (200,206) and not coalesce(r.timed_out,false)
  and r.error_msg is null and strpos(lower(coalesce(r.content_type,r.headers->>'content-type','')),p.mime)>0,false),
  code=r.status_code,checked=t,request_id=null
 from net._http_response r where r.id=p.request_id and r.created>=p.requested-interval '2 seconds';
 update sks_diag7.probe set ok=false,code=null,checked=t,request_id=null where request_id is not null and requested<=t-interval '2 minutes';
 if t+interval '2 minutes'>=cutoff then return;end if;
 for x in select path from sks_diag7.probe where request_id is null and
   (checked is null or checked<=t-case when ok then interval '6 hours' else interval '5 minutes' end)
   order by path limit 8 loop
  begin
   rid:=net.http_get(url:='https://stopkrwotokom-system.pl/'||x.path,headers:='{"Range":"bytes=1-7","Accept-Encoding":"identity"}'::jsonb,timeout_milliseconds:=8000);
   update sks_diag7.probe set request_id=rid,requested=t where path=x.path;
  exception when others then
   update sks_diag7.probe set ok=false,code=null,requested=t,checked=t where path=x.path;
  end;
 end loop;
end $fn$;

create function sks_diag7.capture(k text,ident uuid,payload jsonb,problems text[],t timestamptz,daily boolean,pending text[])
returns void language plpgsql security invoker set search_path='' as $fn$
declare s bigint; old jsonb; fail text; step text;
begin
 select seq,data into s,old from sks_diag7.item where kind=k and ref=ident;
 if s is null then
  insert into sks_diag7.item(kind,ref,data,changed,verified) values(k,ident,payload,t,t) returning seq into s;
 elsif old is distinct from payload or daily or cardinality(problems)>0 then
  update sks_diag7.item set data=payload,changed=case when old is distinct from payload then t else changed end,verified=t where seq=s;
 end if;
 if old is distinct from payload or daily then
   step:=case when k='flow' then concat_ws(' / ',payload->>'mail',payload->>'exam',payload->>'decision',payload->>'notice')
     when k='account' then coalesce(payload->>'status','check') else 'service' end;
   insert into sks_diag7.history(seq,observed,step) values(s,t,step);
 end if;
 update sks_diag7.incident set cleared=t where seq=s and cleared is null and not(reason=any(problems));
 foreach fail in array problems loop
    insert into sks_diag7.incident as i(seq,reason,since) values(s,fail,t)
    on conflict (seq,reason) where cleared is null do update set confirmed=t
     where i.confirmed is null and i.since<=t-interval '5 minutes' and not (i.reason=any(pending));
 end loop;
end $fn$;

-- Read last attempt and delivery evidence without touching jobs or viewing attachments.
create function sks_diag7.flows(t timestamptz,start_at timestamptz,daily boolean) returns void
language plpgsql security invoker set search_path='' as $fn$
declare r record; issues text[]; stage text; access_state text; cname text; state text;
begin
 for r in
  select e.id,e.created_at,e.source,e.licence_years,e.started_at,e.finished_at,e.attempt_no,
   e.correct_count>=21 as passed,e.candidate_name_required as required,
   (nullif(btrim(e.candidate_first),'') is not null and nullif(btrim(e.candidate_last),'') is not null) as named,
   j.created_at queued,j.status mail,j.first_attempt_at first_try,j.provider_event_at delivered_at,j.attempts,j.initial,
   d.state decision,d.changed_at decided,d.target, a.user_id linked,a.enabled,a.valid_until,
   c.restriction, u.last_sign_in_at is not null as signed_in, u.id auth_id,
   n.sent_state notice, n.observed notice_at, proof.kind proof_step,
   exists(select 1 from public.sks_exam_payment_review q where q.invitation_id=e.id and q.resolved_at is null) as review
  from public.sks_exam_invitations e
  left join lateral (select m.status,m.created_at,m.first_attempt_at,m.provider_event_at,m.attempts,m.initial
     from public.sks_exam_email_jobs m where m.invitation_id=e.id order by m.created_at desc,m.id desc limit 1) j on true
  left join public.sks_instructor_decisions d on d.exam_id=e.id
  left join sks_private.exam_proof proof on proof.exam_id=e.id
  left join public.instructor_access a on a.user_id=d.target
  left join public.sks_credentials c on c.user_id=d.target
  left join auth.users u on u.id=d.target and u.deleted_at is null
  left join sks_diag7.notice n on n.invitation=e.id
  where not e.pilot and (e.created_at>=start_at-interval '30 days' or d.changed_at>=start_at or
     j.created_at>=start_at or e.started_at>=start_at or e.finished_at>=start_at or e.finished_at is null or d.state in ('sending','retry')
     or exists(select from public.sks_exam_payment_review q where q.invitation_id=e.id and q.resolved_at is null)
     or exists(select from sks_diag7.item i where i.kind='flow' and i.ref=e.id))
 loop
  issues:='{}';
  stage:=case when r.finished_at is not null and r.passed then 'passed'
     when r.finished_at is not null and r.attempt_no>=3 then 'failed'
     when r.finished_at is not null then 'retake' when r.started_at is not null then 'running' else 'waiting' end;
  cname:=case when r.named then 'saved' when r.started_at is null then 'before'
         when r.required then 'missing' else 'legacy' end;
  state:=coalesce(r.mail,'missing');
  access_state:=case when r.decision is distinct from 'approved' then 'pending'
    when r.linked is null or r.auth_id is null then 'missing'
    when r.restriction is not null then 'held'
    when r.valid_until<(t at time zone 'Europe/Warsaw')::date then 'expired'
    when not r.enabled or r.valid_until is null then 'disabled'
    when r.signed_in then 'active' else 'first_login' end;
  if r.review then issues:=array_append(issues,'review'); end if;
  if cname='missing' then issues:=array_append(issues,'name'); end if;
  if state='missing' and r.created_at<=t-interval '15 minutes' then issues:=array_append(issues,'no_queue');
  elsif state in ('pending','sending') and r.queued<=t-interval '15 minutes' then issues:=array_append(issues,'queue_stuck');
  elsif state in ('failed','review','bounced','suppressed') then issues:=array_append(issues,'mail_'||state);
  elsif state='delayed' and r.queued<=t-interval '15 minutes' then issues:=array_append(issues,'mail_delayed');
  elsif state='accepted' and r.started_at is null and r.queued>=start_at and r.queued<=t-interval '30 minutes'
    then issues:=array_append(issues,'no_receipt');
  end if;
  if r.decision='retry' or (r.decision='sending' and r.decided<=t-interval '15 minutes') then issues:=array_append(issues,'approval'); end if;
  if access_state in ('missing','disabled') and r.decided<=t-interval '15 minutes' then issues:=array_append(issues,'not_active'); end if;
  if r.decision='approved' and r.decided between start_at and t-interval '15 minutes' and r.notice is null
     then issues:=array_append(issues,'notice_unseen'); end if;
  if r.notice='rejected' then issues:=array_append(issues,'notice_failed');
  elsif r.notice='unknown' then issues:=array_append(issues,'notice_unclear'); end if;
  perform sks_diag7.capture('flow',r.id,jsonb_build_object(
   'source',r.source,'years',r.licence_years,'created',r.created_at,'review',r.review,
   'mail',state,'queued',r.queued,'firstTry',r.first_try,'providerAt',r.delivered_at,'attempts',r.attempts,'initial',r.initial,
   'exam',stage,'attempt',r.attempt_no,'started',r.started_at,'finished',r.finished_at,'name',cname,
   'proof',r.proof_step,'decision',r.decision,'decided',r.decided,'account',access_state,
   'notice',r.notice,'noticeAt',r.notice_at,'observedApproval',r.decided>=start_at),issues,t,daily,'{}');
 end loop;
end $fn$;

create function sks_diag7.inspect_portal(t timestamptz, daily boolean) returns jsonb
language plpgsql security invoker set search_path='' as $fn$
declare
 site record; obs record; verdict jsonb; worker record; errors text[]:='{}'; awaiting text[]:='{}';
 bad text[]:='{}'; missing text[]:='{}'; status text; checkset jsonb; v boolean; akey text;
 complete boolean; catalog int; course_policy boolean; library_policy boolean; safeqr boolean;
 cfg_ok boolean; expiry_ok boolean; unlinked int; fail_count int; test_count int;
begin
 -- Mirror the portal's preference for a corrected 1.0.1 document when available.
 select count(*) into catalog from unnest(array['SK-01_Preambula_SKS','SK-02_Karta_programu_SKS',
   'SK-03_Standard_szkoleniowy_SKS','SKS-P01_Kurs_podstawowy','SKS_Komplet']) as docs(prefix)
 cross join lateral (
   select o.metadata->>'size' as bytes from storage.objects o join storage.buckets b on b.id=o.bucket_id
     where o.bucket_id='instructor-materials' and not b.public and o.name in (docs.prefix||'_1.0.pdf',docs.prefix||'_1.0.1.pdf')
     order by (o.name=docs.prefix||'_1.0.1.pdf') desc limit 1
 ) chosen where chosen.bytes ~ '^[1-9][0-9]{2,}$';
 library_policy:=has_table_privilege('authenticated','storage.objects','SELECT') and has_function_privilege('authenticated','public.portal_has_access()','execute')
  and exists(select from pg_policies where schemaname='storage' and tablename='objects' and policyname='sk_read_private_materials' and cmd='SELECT' and qual like '%portal_has_access%')
  and (select relrowsecurity from pg_class where oid='storage.objects'::regclass);
 course_policy:=has_table_privilege('authenticated','public.sk_courses','INSERT') and has_table_privilege('authenticated','public.sk_courses','SELECT')
   and (select relrowsecurity from pg_class where oid='public.sk_courses'::regclass)
   and exists(select from pg_policies where schemaname='public' and tablename='sk_courses' and cmd='INSERT' and with_check like '%instructor_user_id%' and with_check like '%portal_has_access%');
 safeqr:=has_function_privilege('anon','public.sks_verify_credential(text)','execute')
       and has_function_privilege('authenticated','public.portal_my_credential()','execute');
 for site in select k, bool_and(p.ok is true) as ok, bool_or(p.ok is false) as failed
     from sks_diag7.probe p cross join lateral unnest(p.areas) k group by k
 loop
   if site.failed then bad:=array_append(bad,site.k);
   elsif not site.ok then missing:=array_append(missing,site.k); end if;
 end loop;
 select worker_seen_at,mode,mail_enabled into worker from public.sks_exam_control limit 1;
 cfg_ok:=coalesce(worker.mode='live' and worker.mail_enabled and worker.worker_seen_at>=t-interval '3 minutes',false)
     and exists(select from cron.job where jobname='sks-exam-mail' and active);
 expiry_ok:=exists(select from cron.job where jobname='sks-exam-expiry' and active);
 select count(*) into unlinked from public.sks_exam_payment_review q where resolved_at is null and not exists
    (select from public.sks_exam_invitations e where e.id=q.invitation_id);
 if not cfg_ok then errors:=array_append(errors,'worker');end if;
 if not expiry_ok then errors:=array_append(errors,'expiry');end if;
 if unlinked>0 then errors:=array_append(errors,'orphan');end if;
 if catalog<>5 or library_policy is not true then errors:=array_append(errors,'library');end if;
 if course_policy is not true then errors:=array_append(errors,'form');end if;
 if safeqr is not true then errors:=array_append(errors,'verification');end if;
 foreach akey in array bad loop
   errors:=array_append(errors,'file_'||akey);
   if exists(select from sks_diag7.probe p where akey=any(p.areas) and p.ok is false and p.request_id is not null)
   then awaiting:=array_append(awaiting,'file_'||akey); end if;
 end loop;
 perform sks_diag7.capture('service','00000000-0000-0000-0000-000000000000',
   jsonb_build_object('mailOk',cfg_ok,'expiryOk',expiry_ok,'orphan',unlinked,'filesBad',bad,'catalog',catalog,'library',library_policy,'courses',course_policy,'qr',safeqr),errors,t,daily,awaiting);
 for obs in
   select a.user_id,a.instructor_id,a.display_name,a.valid_until,a.updated_at,a.enabled,
     btrim(coalesce(a.given_name,''))<>'' and btrim(coalesce(a.family_name,''))<>'' and
      btrim(a.display_name)=btrim(a.given_name)||' '||btrim(a.family_name) as has_names,
     c.code,c.issued_at,c.restriction,u.id is not null and (u.banned_until is null or u.banned_until<=t) as auth_ok,
     u.last_sign_in_at is not null as signed_in
    from public.instructor_access a left join public.sks_credentials c using(user_id)
    left join auth.users u on u.id=a.user_id and u.deleted_at is null
    where not exists(select from public.portal_admins p where p.user_id=a.user_id)
 loop
   errors:='{}';checkset:='{}';verdict:=null;
   status:=case when obs.restriction is not null then 'held'
    when not obs.enabled then 'disabled' when obs.valid_until<(t at time zone 'Europe/Warsaw')::date then 'expired' else 'active' end;
   if status='active' then
    complete:=coalesce(obs.auth_ok and obs.has_names and obs.instructor_id like 'SKS-I-%' and obs.valid_until is not null,false);
    if not complete then errors:=array_append(errors,'account'); end if;
    if obs.code is not null then verdict:=public.sks_verify_credential(replace(obs.code::text,'-','')); end if;
    checkset:=jsonb_build_object('account',complete);
    foreach akey in array array['pl','en','qr','materials','pdf','courses'] loop
      v:=coalesce(case
       when akey in ('pl','en') then complete and obs.code is not null
       when akey='qr' then safeqr and verdict->>'status'='active' and verdict->>'display_name'=obs.display_name
              and verdict->>'instructor_id'=obs.instructor_id and verdict->>'valid_until'=to_char(obs.valid_until,'YYYY-MM-DD')
       when akey='materials' then catalog=5 and library_policy and complete
       when akey='pdf' then complete
       when akey='courses' then course_policy and complete end,false);
      if not v and akey='qr' and safeqr and complete then errors:=array_append(errors,'qr'); end if;
      if not v and akey='pl' and complete then errors:=array_append(errors,'card'); end if;
      if akey=any(bad) then v:=false; elsif v and akey=any(missing) then v:=null; end if;
      checkset:=checkset||jsonb_build_object(akey,v);
    end loop;
   end if;
   perform sks_diag7.capture('account',obs.user_id,jsonb_build_object('tests',checkset,'status',status,'login',obs.signed_in,
      'changed',obs.updated_at,'issued',obs.issued_at),errors,t,daily,'{}');
 end loop;
 select count(*) filter(where ok is false),count(*) filter(where ok is not null) into fail_count,test_count from sks_diag7.probe;
 return jsonb_build_object('worker',worker.worker_seen_at,'probes',test_count,'failed',fail_count,'total',(select count(*) from sks_diag7.probe));
end $fn$;
create function sks_diag7.tick() returns void language plpgsql security invoker
set search_path='' set timezone='UTC' set lock_timeout='1s' as $fn$
declare t timestamptz:=clock_timestamp(); p sks_diag7.pilot%rowtype; daily boolean; payload jsonb;
begin
 if not pg_try_advisory_xact_lock(183547,70029) then return; end if;
 select * into p from sks_diag7.pilot where id;
 if not found then return; end if;
 if t>=p.deadline or p.stopped is not null then
   if exists(select from cron.job where jobname='sks-diag-7d-v1' and command='set statement_timeout=''10s''; select sks_diag7.tick();') then
    perform cron.unschedule('sks-diag-7d-v1');
   end if;
   if p.stopped is null then
    update sks_diag7.pilot set stopped=t where id;
    update sks_diag7.item set ref=null where ref is not null;
    -- Keep only the result and time of the observed notification, with a new unrelated key.
    update sks_diag7.notice set invitation=gen_random_uuid()
      where observed>=p.began and observed<p.deadline;
   end if;
   return;
 end if;
 daily:=p.full_check is null or t>=p.full_check+interval '24 hours';
 begin
  perform sks_diag7.probe_files(t,p.deadline);
  payload:=sks_diag7.inspect_portal(t,daily);
  perform sks_diag7.flows(t,p.began,daily);
  update sks_diag7.item i set ref=null,data='{"status":"removed"}',changed=t
    where i.ref is not null and ((kind='account' and (not exists(select from public.instructor_access a where a.user_id=i.ref)
            or exists(select from public.portal_admins a where a.user_id=i.ref)))
     or (kind='flow' and not exists(select from public.sks_exam_invitations e where e.id=i.ref and not e.pilot)));
  update sks_diag7.incident x set cleared=t where x.cleared is null and exists
    (select from sks_diag7.item i where i.seq=x.seq and i.ref is null);
  update sks_diag7.pilot set heartbeat=t,runs=runs+1,full_check=case when daily then t else full_check end,
   samples=samples+daily::int,meta=payload where id;
 exception when others then
  if p.runs=0 then raise; end if;
  update sks_diag7.pilot set faults=faults+1,last_fault=t where id;
 end;
end $fn$;
-- Observe only the response after an existing approval, scoped to the same administrator.
create function sks_diag7.observe_approval(eid uuid, result text) returns jsonb language plpgsql
security definer set search_path='' as $fn$
declare t timestamptz:=clock_timestamp();
begin
 if auth.uid() is null or public.portal_is_admin() is distinct from true then raise insufficient_privilege; end if;
 perform public.sks_exam_admin_email();
 if result is not null and result in ('accepted','unknown','rejected') and exists(
   select 1 from sks_diag7.pilot p join public.sks_instructor_decisions d on d.exam_id=eid
   join public.sks_exam_invitations e on e.id=d.exam_id and not e.pilot
   where d.actor=auth.uid() and d.state='approved' and d.changed_at>=greatest(p.began,t-interval '5 minutes')
    and p.stopped is null and t<p.deadline
 ) then
   insert into sks_diag7.notice values(eid,result,t) on conflict(invitation) do nothing;
 end if;
 return '{}'::jsonb;
end $fn$;
create function sks_diag7.view_report() returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare p sks_diag7.pilot%rowtype; t timestamptz:=statement_timestamp(); visible boolean;
begin
 if auth.uid() is null or public.portal_is_admin() is distinct from true then raise insufficient_privilege; end if;
 perform public.sks_exam_admin_email();
 select * into p from sks_diag7.pilot where id;
 if not found then return '{"mode":"idle"}'::jsonb; end if;
 visible:=t<p.deadline and p.stopped is null;
 return jsonb_build_object(
   'mode',case when not visible then 'end'
      when p.heartbeat is null or t-p.heartbeat>interval '3 minutes' or p.last_fault>p.heartbeat or
       not exists(select from cron.job where jobname='sks-diag-7d-v1' and active) then 'stale' else 'live' end,
   'now',t,'begin',p.began,'until',p.deadline,'stopped',p.stopped,'checked',p.heartbeat,'full',p.full_check,
   'runs',p.runs,'days',p.samples,'errors',p.faults,'meta',p.meta,
   'summary',(select jsonb_build_object('total',count(*),'open',count(*) filter(where confirmed is not null and cleared is null),
     'repeat',count(*) filter(where confirmed is null and cleared is null),'closed',count(*) filter(where cleared is not null and confirmed is not null))
    from sks_diag7.incident),
   'files',(select coalesce(jsonb_agg(path order by path),'[]'::jsonb) from sks_diag7.probe where ok is false),
   'rows',(select coalesce(jsonb_agg(item order by typ,started desc,seq desc),'[]'::jsonb) from (
     select i.seq, i.kind typ, i.data->>'created' started,
      jsonb_build_object('no',i.seq,'kind',i.kind,'data',i.data,'changed',i.changed,'checked',i.verified,
        'label',case when i.kind='account' then a.instructor_id when i.kind='flow' then
           left(split_part(e.candidate_email,'@',1),3)||'…@'||split_part(e.candidate_email,'@',2) end,
        'alerts',coalesce((select jsonb_agg(jsonb_build_object('code',x.reason,'from',x.since,'confirmed',x.confirmed) order by x.reason)
          from sks_diag7.incident x where x.seq=i.seq and x.cleared is null),'[]'::jsonb)) item
     from sks_diag7.item i left join public.instructor_access a on visible and i.kind='account' and a.user_id=i.ref
       left join public.sks_exam_invitations e on visible and i.kind='flow' and e.id=i.ref
     where (i.data->>'status') is distinct from 'removed'
   ) v),
   'events',(select coalesce(jsonb_agg(to_jsonb(x) order by x.since desc),'[]'::jsonb) from
     (select seq,reason,since,confirmed,cleared from sks_diag7.incident order by since desc limit 80) x),
   'log',(select coalesce(jsonb_agg(to_jsonb(x) order by x.observed desc),'[]'::jsonb) from
     (select seq,observed,step from sks_diag7.history order by observed desc,seq limit 160) x)
 );
end $fn$;
create function public.portal_admin_diag7() returns jsonb language sql stable security invoker set search_path=''
 as $$select sks_diag7.view_report()$$;
create function public.portal_admin_diag7_receipt(p_exam uuid,p_result text) returns jsonb language sql security invoker set search_path=''
 as $$select sks_diag7.observe_approval(p_exam,p_result)$$;
revoke all on all tables in schema sks_diag7 from public,anon,authenticated,service_role;
revoke all on all sequences in schema sks_diag7 from public,anon,authenticated,service_role;
revoke all on all functions in schema sks_diag7 from public,anon,authenticated,service_role;
revoke all on function public.portal_admin_diag7(),public.portal_admin_diag7_receipt(uuid,text) from public,anon,authenticated,service_role;
grant usage on schema sks_diag7 to authenticated;
grant execute on function sks_diag7.view_report(),sks_diag7.observe_approval(uuid,text),public.portal_admin_diag7(),public.portal_admin_diag7_receipt(uuid,text) to authenticated;
alter table sks_diag7.pilot enable row level security;
alter table sks_diag7.probe enable row level security;
alter table sks_diag7.item enable row level security;
alter table sks_diag7.incident enable row level security;
alter table sks_diag7.history enable row level security;
alter table sks_diag7.notice enable row level security;
notify pgrst,'reload schema';
