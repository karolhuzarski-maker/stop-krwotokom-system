-- SKS. Only new objects. No changes to portal data, permissions, triggers or jobs.
begin;
set local lock_timeout='2s';
set local statement_timeout='25s';
do $pre$
begin
 if to_regnamespace('sks_directory') is not null or to_regnamespace('sks_lab33') is not null
 or to_regprocedure('public.sks_directory_rpc(text,jsonb,uuid,uuid,text)') is not null
 or to_regclass('public.sks_credentials') is null or to_regclass('public.instructor_access') is null
 or to_regclass('public.portal_admins') is null or to_regclass('auth.sessions') is null
 or current_setting('server_version_num')::integer<150000
 then raise exception 'SKS directory: wrong base or previous installation'; end if;
 if exists(select from public.instructor_access where instructor_id in ('TEST-I-A','TEST-I-B','TEST-HQ'))
 or exists(select from pg_class where oid in ('public.sks_credentials'::regclass, 'public.instructor_access'::regclass,
  'public.portal_admins'::regclass) and not relrowsecurity)
 then raise exception 'SKS directory: base RLS or environment'; end if;
end $pre$;
create schema sks_directory;
revoke all on schema sks_directory from public, anon, authenticated;
grant usage on schema sks_directory to service_role;
create table sks_directory.cards (
 owner_id uuid primary key references auth.users(id) on delete cascade,
 card_id uuid unique not null default gen_random_uuid(),
 listing_id uuid unique not null default gen_random_uuid(),
 draft jsonb, published jsonb, wants_public boolean not null default false,
 consent_at timestamptz, consent_version text,
 moderation text not null default 'ok' check(moderation in ('ok','hidden','blocked')),
 rev int not null default 0,
 changed_at timestamptz not null default now(),
 check (not wants_public or (published is not null and consent_at is not null and consent_version is not null)),
 check (octet_length(draft::text)<=150000 and octet_length(published::text)<=150000)
);
-- Minimal evidence only. No raw photos, addresses, contact values or search strings in the audit.
create table sks_directory.events (
 owner_id uuid not null references auth.users(id) on delete cascade,
 actor_id uuid references auth.users(id) on delete set null,
 action text not null, at_time timestamptz not null default clock_timestamp(),
 version text, fields text[], rev int not null
);
create index directory_event_time on sks_directory.events(at_time);
create table sks_directory.limits (bucket text not null, slot bigint not null, hits int not null, primary key(slot,bucket));
alter table sks_directory.cards enable row level security;
alter table sks_directory.events enable row level security;
alter table sks_directory.limits enable row level security;
-- RLS default deny. All API access must pass through the bounded entrypoint.
revoke all on all tables in schema sks_directory from public,anon,authenticated,service_role;
create sequence sks_directory.turns minvalue 0 start 0;
create function sks_directory.fold(s text) returns text language sql immutable strict set search_path=''
as $$ select lower(translate(btrim(s),'ĄĆĘŁŃÓŚŹŻąćęłńóśźż','ACELNOSZZacelnoszz')) $$;

create function sks_directory.project(d jsonb) returns jsonb language sql immutable strict set search_path=''
as $$
 select jsonb_strip_nulls(jsonb_build_object('name',d->>'name','city',d->>'city','region',d->>'region',
 'place',case when d->'show' ? 'radius' and (d->>'radius')::int>0 then d->'place' end)) ||
 coalesce((select jsonb_object_agg(k,d->k)
 from unnest(array['area','radius','skills','about','photo','phone','email','web','fb','ig','li']) as x(k)
 where d->'show' ? k and nullif(d->>k,'') is not null),'{}'::jsonb)
$$;
create view sks_directory.registry with (security_invoker=true) as
select x.user_id,x.instructor_id,x.display_name,x.status='active' as active,
 x.status as license_status,x.valid_until as license_until
from (
 select i.user_id,i.instructor_id,i.display_name,i.valid_until,
   case
    when c.user_id is null or c.code is null then 'missing'
    when c.restriction in ('suspended','revoked') then c.restriction
    when c.restriction is not null or i.enabled is not true or i.valid_until is null
      or nullif(btrim(i.display_name),'') is null or nullif(btrim(i.instructor_id),'') is null then 'inactive'
    when i.valid_until < (statement_timestamp() at time zone 'Europe/Warsaw')::date then 'expired'
    else 'active'
   end as status
 from public.instructor_access i left join public.sks_credentials c on c.user_id=i.user_id
) x;
create view sks_directory.entries with (security_invoker=true) as
 select t.*, r.instructor_id, r.display_name, coalesce(r.active,false) active,
 (r.active is true and t.wants_public and t.moderation='ok' and t.consent_at is not null
 and t.consent_version='SKS-K5' and t.published is not null) as visible
 from sks_directory.cards t left join sks_directory.registry r on r.user_id=t.owner_id;
create function sks_directory.take_quota(k text, max_hits int) returns boolean language plpgsql set search_path='' as $$
declare m bigint := floor(extract(epoch from statement_timestamp())/60); n int;
begin
 insert into sks_directory.limits values(k,m,1)
 on conflict (slot,bucket) do update set hits=sks_directory.limits.hits+1
 returning hits into n;
 return n<=max_hits;
end $$;

-- Public traffic is off until the explicit activation step. Only the DB owner can switch it on.
create table sks_directory.runtime (
 id boolean primary key default true check(id),
 release text not null default 'SKS-K5' check (release='SKS-K5'),
 state text not null default 'paused' check(state in ('paused','preview','live')),
 routing boolean not null default false,
 lease uuid, pending text, next_at timestamptz not null default '-infinity', day_number date, day_hits int not null default 0,
 housekeeping timestamptz not null default now()
);
insert into sks_directory.runtime(id) values(true);
alter table sks_directory.runtime enable row level security;
-- One directed pair of public PRNG points. No identity, address, search, or license data.
create table sks_directory.road_cache (
 provider text not null check(length(provider)=64), origin_id int not null, destination_id int not null,
 meters double precision check(meters between 0 and 5000000),
 valid_to timestamptz not null,
 primary key(provider,destination_id,origin_id)
);
create index directory_road_expiry on sks_directory.road_cache(valid_to);
alter table sks_directory.road_cache enable row level security;
create function sks_directory.road_io(op text,p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare
  provider_id text:=p->>'provider'; dest int:=(p->>'to')::int;
  vals jsonb; missing int[]; budget boolean:=coalesce((p->>'limited')::boolean,true);
  fingerprint text;
  today date:=(clock_timestamp() at time zone 'UTC')::date; token uuid;
begin
 if provider_id is null or provider_id !~ '^[0-9a-f]{64}$' or dest is null or dest<1
 or not exists(select from sks_directory.runtime where id and routing and state='live') then return '{"error":"router"}'; end if;
 if op='route_plan' then
   if jsonb_typeof(p->'ids') is distinct from 'array' or jsonb_array_length(p->'ids') not between 1 and 4000
     then return '{"error":"input"}'; end if;
   with req as (select distinct v::int src from jsonb_array_elements_text(p->'ids') e(v))
   select coalesce(jsonb_object_agg(src,c.meters) filter(where c.origin_id is not null),'{}'),
     array_agg(src order by src) filter(where c.origin_id is null) into vals,missing
   from req left join sks_directory.road_cache c on c.provider=provider_id and c.destination_id=dest
    and c.origin_id=src and c.valid_to>statement_timestamp();
   if missing is null then return jsonb_build_object('distances',vals,'missing','[]'::jsonb); end if;
   if cardinality(missing) > (case when budget then 50 else 250 end) then return '{"error":"narrow"}'; end if;
   fingerprint:=md5(concat(provider_id,'|',dest,'|',missing::text));
   if p->>'wait'='true' then
     if exists(select from sks_directory.runtime where id and lease is not null and pending=fingerprint and next_at>clock_timestamp()) then
       return '{"pending":true}';
     end if;
     return '{"error":"slow"}';
   end if;
   if budget then
     -- One global lease shared across regions and restarts. On worker failure it expires by itself.
     update sks_directory.runtime set pending=fingerprint,lease=gen_random_uuid(),next_at=clock_timestamp()+interval '20 seconds',
        day_hits=case when day_number=today then day_hits+1 else 1 end,day_number=today
      where id and state='live' and routing and next_at<=clock_timestamp()
       and (day_number is distinct from today or day_hits<240) returning lease into token;
     if token is null then
       -- Read the completed result on a fresh snapshot after a concurrent Edge request.
       if exists(select from sks_directory.runtime where id and pending=fingerprint) then return '{"pending":true}'; end if;
       return '{"error":"slow"}';
     end if;
   elsif not sks_directory.take_quota('dedicated',240) then return '{"error":"slow"}';
   end if;
   return jsonb_build_object('distances',vals,'missing',missing,'lease',token);
 end if;
 if op<>'route_commit' or jsonb_typeof(p->'values') is distinct from 'object' then return '{"error":"input"}'; end if;
 if budget then
   update sks_directory.runtime set lease=null,pending=case when p->'values'='{}'::jsonb then null else pending end,next_at=clock_timestamp()+interval '6 seconds'
     where id and lease=(p->>'lease')::uuid and next_at>clock_timestamp() and state='live' and routing;
   if not found then return '{"error":"slow"}'; end if;
 end if;
 if (select count(*) from jsonb_each(p->'values')) > (case when budget then 50 else 250 end)
   then return '{"error":"input"}'; end if;
 insert into sks_directory.road_cache(provider,origin_id,destination_id,meters,valid_to)
  select provider_id,k::int,dest,v::double precision,clock_timestamp()+
   case when v is null then interval '60 seconds' else interval '24 hours' end
  from jsonb_each_text(p->'values') z(k,v) order by k::int
  on conflict(provider,destination_id,origin_id) do update set meters=excluded.meters,valid_to=excluded.valid_to;
 return '{"ok":true}';
end $$;

-- This private definer reads only necessary columns and checks the caller and active session.
create function sks_directory.dispatch(op text, p jsonb, uid uuid, sid uuid, net text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 c sks_directory.cards%rowtype; owner uuid; answer jsonb; info jsonb; active_now boolean;
 needle text; city_q text; area_q text; reg text; dist int; first_row int; turn bigint;
 mode text; authorized boolean; admin boolean; scope text[]; quota text;
begin
 if auth.uid() is not null or current_setting('role',true) is distinct from 'service_role'
   then raise insufficient_privilege; end if;
 if op is null or p is null or jsonb_typeof(p)<>'object' or octet_length(p::text)>152000
   then return '{"error":"input"}'; end if;
 if not exists(select from sks_directory.runtime where id and state='live') then
    if op in ('origins','contact','search','route_plan','route_commit','publish')
    or not exists(select from sks_directory.runtime where id and state='preview')
    then return '{"error":"offline"}'; end if;
 end if;
 if op in ('route_plan','route_commit') then
   if uid is not null or sid is not null or net is null or net !~ '^[0-9a-f]{64}$' then raise insufficient_privilege; end if;
   return sks_directory.road_io(op,p);
 end if;
 if exists(select from sks_directory.runtime where id and housekeeping<=now()-interval '1 hour') then
   update sks_directory.runtime set housekeeping=now() where id and housekeeping<=now()-interval '1 hour';
   if found then perform sks_directory.cleanup(); end if;
 end if;
 if op in ('search','contact','origins') then
  if uid is not null or sid is not null then raise insufficient_privilege; end if;
  if net is null or net !~ '^[0-9a-f]{64}$' then return '{"error":"input"}'; end if;
  quota := op;
  if not sks_directory.take_quota('global-'||quota,case when quota='search' then 1500 when quota='origins' then 900 else 600 end)
    or not sks_directory.take_quota(net||quota,case when quota in ('search','origins') then 36 else 12 end)
   then return '{"error":"limit"}'; end if;
  if op='contact' then
   select jsonb_strip_nulls(jsonb_build_object('phone',published->>'phone','email',published->>'email',
     'web',published->>'web','fb',published->>'fb','ig',published->>'ig','li',published->>'li')) into answer
    from sks_directory.entries where visible and listing_id=(p->>'id')::uuid;
   return coalesce(answer,'{"error":"gone"}'::jsonb);
  end if;
  reg:=coalesce(p->>'region',''); needle:=sks_directory.fold(coalesce(p->>'q',''));
  city_q:=sks_directory.fold(coalesce(p->>'city','')); area_q:=sks_directory.fold(coalesce(p->>'area',''));
  dist:=coalesce((p->>'min')::int,-1); first_row:=greatest(0,coalesce((p->>'offset')::int,0));
  -- Service-only preflight. The handler keeps the town IDs and thresholds private.
  if op='origins' then
   select jsonb_build_object('bases',coalesce(jsonb_object_agg(base,km),'{}'::jsonb)) into answer
    from (select published->>'place' base,max((published->>'radius')::int) km from sks_directory.entries
     where visible and published ? 'place' and (published->>'radius')::int>0
      and (reg='' or published->>'region'=reg)
      and (needle='' or strpos(sks_directory.fold(published->>'name'),needle)>0)
      and (city_q='' or strpos(sks_directory.fold(published->>'city'),city_q)>0)
      and (area_q='' or strpos(sks_directory.fold(published->>'area'),area_q)>0)
      and (dist=-1 or (dist>0 and (published->>'radius')::int>=dist)) group by 1) t;
   return answer;
  end if;
  if p ? 'near' and jsonb_typeof(p->'meters') is distinct from 'object' then return '{"error":"input"}'; end if;
  turn:=coalesce((p->>'turn')::bigint,nextval('sks_directory.turns'));
  -- Check visibility and each individual radius again AFTER routing, before pagination.
  with candidates as materialized (
    select listing_id,instructor_id,(published->>'radius')::int radius,
      case when p ? 'near' then (p->'meters'->>(published->>'place'))::double precision end as met
    from sks_directory.entries
    where visible and (reg='' or published->>'region'=reg)
     and (needle='' or strpos(sks_directory.fold(published->>'name'),needle)>0)
     and (city_q='' or strpos(sks_directory.fold(published->>'city'),city_q)>0)
     and (area_q='' or strpos(sks_directory.fold(published->>'area'),area_q)>0)
     and (dist=-1 or (dist=0 and (published->>'radius')::int=0)
                  or (dist>0 and (published->>'radius')::int>=dist))
  ), matches as materialized (
    select listing_id,met,row_number() over(partition by met order by instructor_id,listing_id)-1 rn,
      count(*) over(partition by met) n from candidates
    where not (p ? 'near') or (radius>0 and met>=0 and met<=radius*1000
      and (coalesce((p->>'maxKm')::int,0)=0 or met<=(p->>'maxKm')::int*1000))
  ), batch as (
    select listing_id,met,mod(rn+n-mod(turn,n),n) pos
    from matches order by met,pos offset first_row limit 6
  )
  select jsonb_build_object('total',(select count(*) from matches),'turn',turn,'rows',
    coalesce(jsonb_agg((e.published-array['phone','email','web','fb','ig','li','place'])||
      (case when met is null then '{}'::jsonb else jsonb_build_object('meters',met) end)||
      jsonb_build_object('id',e.listing_id,'number',e.instructor_id,'active',true,
        'channels',(select jsonb_agg(k) from unnest(array['phone','email','web','fb','ig','li']) as x(k)
          where e.published ? k)) order by b.met,b.pos),'[]')) into answer
   from batch b join sks_directory.entries e using(listing_id) where e.visible;
  return answer;
 end if;

 authorized:=uid is not null and sid is not null and exists(select from auth.sessions s
   where s.user_id=uid and s.id=sid and (s.not_after is null or s.not_after>now()));
 if not authorized or not exists(select from public.instructor_access where user_id=uid) then return '{"error":"auth"}'; end if;
 admin:=exists(select from public.portal_admins a join sks_directory.registry r using(user_id)
  where a.user_id=uid and r.active);
 if op in ('admin','inspect','moderate') and not admin then return '{"error":"forbidden"}'; end if;
 if op not in ('withdraw','remove','hide') and not sks_directory.take_quota('user-'||uid,60)
   then return '{"error":"limit"}'; end if;
 if op='admin' then
  needle:=sks_directory.fold(coalesce(p->>'q','')); reg:=coalesce(p->>'region','');
  first_row:=greatest(0,coalesce((p->>'offset')::int,0));
  with catalog as materialized (
    select e.card_id id,e.rev,e.visible,e.moderation,e.instructor_id num,e.display_name person,e.active,
    e.wants_public requested,e.draft is not null as saved, e.consent_at is not null as consent,
    coalesce(e.published->>'name',e.draft->>'name','') as name, e.draft->>'name' as edited,
    coalesce(e.published->>'region',e.draft->>'region','') as region
    from sks_directory.entries e where e.draft is not null or e.moderation<>'ok'
  ), filtered as (
    select * from catalog where (reg='' or region=reg) and
    (needle='' or strpos(sks_directory.fold(concat_ws(' ',person,name,edited,num)),needle)>0)
  ), page as (select * from filtered order by num,id offset first_row limit 15)
  select jsonb_build_object('rows',coalesce((select jsonb_agg(page order by num,id) from page),'[]'),
   'licenses',(select coalesce(jsonb_agg(jsonb_build_object('number',r.instructor_id,'status',r.license_status,
         'until',r.license_until) order by r.instructor_id),'[]'::jsonb) from (select * from sks_directory.registry where
          needle='' or strpos(sks_directory.fold(concat_ws(' ',display_name,instructor_id)),needle)>0
          order by instructor_id offset greatest(0,coalesce((p->>'licenseOffset')::int,0)) limit 18) r),
   'licenseTotal',(select count(*) from sks_directory.registry where needle='' or
      strpos(sks_directory.fold(concat_ws(' ',display_name,instructor_id)),needle)>0),
   'total',(select count(*) from filtered),'published',(select count(*) from catalog where visible),
   'all',(select count(*) from catalog where saved),'blocked',(select count(*) from catalog where moderation='blocked'),
   'regions',coalesce((select jsonb_object_agg(x.region,jsonb_build_object('visible',v,'all',a)) from
    (select region,count(*) filter(where visible) v,count(*) a from catalog where saved and region<>'' group by region) x),'{}')
  ) into answer;
  return answer;
 end if;
 if op='inspect' then
  select jsonb_build_object('draft',sks_directory.project(draft),'published',published,'number',instructor_id,
        'active',active,'visible',visible,'moderation',moderation)
  into answer from sks_directory.entries where card_id=(p->>'id')::uuid;
  return coalesce(answer,'{"error":"gone"}');
 end if;
 if op not in ('mine','save','publish','hide','withdraw','remove','moderate') then return '{"error":"input"}'; end if;
 owner:=uid;
 if op='moderate' then
  select owner_id into owner from sks_directory.cards where card_id=(p->>'id')::uuid;
  if owner is null then return '{"error":"gone"}'; end if;
 end if;
 if op<>'mine' then
  perform pg_advisory_xact_lock(hashtextextended(owner::text,3021));
 end if;
 select * into c from sks_directory.cards t where t.owner_id=owner;
 select active into active_now from sks_directory.registry where user_id=owner;
 if op<>'mine' then
  if (p->>'rev')::int is distinct from coalesce(c.rev,0) then return '{"error":"stale"}'; end if;
  if op='moderate' then
    mode:=p->>'mode';
    if mode='ok' and active_now is not true then return '{"error":"inactive"}'; end if;
    if mode is null or mode not in ('ok','hidden','blocked') or (c.moderation='blocked' and mode='hidden')
      then return '{"error":"input"}'; end if;
    update sks_directory.cards set moderation=mode where owner_id=owner;
  elsif op in ('save','publish') then
    if active_now is not true then return '{"error":"inactive"}'; end if;
    if c.moderation='blocked' or (op='publish' and c.moderation='hidden') then return '{"error":"hold"}'; end if;
    if jsonb_typeof(p->'data') is distinct from 'object' or jsonb_typeof(p->'data'->'show') is distinct from 'array'
       then return '{"error":"input"}'; end if;
    if op='publish' then
      if p->'consent' is distinct from 'true'::jsonb or p->>'version' is distinct from 'SKS-K5'
        then return '{"error":"consent"}'; end if;
      info:=sks_directory.project(p->'data');
      if coalesce(length(btrim(info->>'name')),0)<2 or coalesce(length(btrim(info->>'city')),0)<2
       or not coalesce(info->>'region'=any(array['dolnośląskie','kujawsko-pomorskie','lubelskie','lubuskie','łódzkie','małopolskie','mazowieckie','opolskie','podkarpackie','podlaskie','pomorskie','śląskie','świętokrzyskie','warmińsko-mazurskie','wielkopolskie','zachodniopomorskie']),false)
       or not(info ?| array['email','phone','web']) then return '{"error":"input"}'; end if;
      if info ? 'photo' and p->'rights' is distinct from 'true'::jsonb then return '{"error":"rights"}'; end if;
      scope:=array(select jsonb_object_keys(info))||array['number','active'];
    end if;
    insert into sks_directory.cards(owner_id,draft) values(owner,p->'data')
     on conflict(owner_id) do update set draft=excluded.draft;
    if op='publish' then
      update sks_directory.cards set published=info,listing_id=gen_random_uuid(),wants_public=true,
       consent_at=clock_timestamp(), consent_version='SKS-K5' where owner_id=owner;
    end if;
  elsif c.owner_id is null or c.draft is null then return '{"error":"gone"}';
  elsif op='hide' then update sks_directory.cards set wants_public=false where owner_id=owner;
  elsif op in ('withdraw','remove') then
   -- Keep only the moderation lock and concurrency token when deleting a profile.
   update sks_directory.cards set wants_public=false,consent_at=null,consent_version=null,
    published=null,listing_id=gen_random_uuid(),draft=case when op='remove' then null else draft end
    where owner_id=owner;
  end if;
  update sks_directory.cards set rev=rev+1,changed_at=clock_timestamp() where owner_id=owner returning * into c;
  insert into sks_directory.events(owner_id,actor_id,action,version,fields,rev)
    values(owner,uid,coalesce(mode,op),'SKS-K5',scope,c.rev);
  if op='moderate' then return '{"ok":true}'; end if;
 end if;
 select jsonb_build_object('number',r.instructor_id,'active',coalesce(r.active,false),
 'license',jsonb_build_object('status',coalesce(r.license_status,'missing'),'until',r.license_until),'rev',coalesce(t.rev,0),
 'moderation',coalesce(t.moderation,'ok'),'draft',t.draft,'published',t.published,
 'visible',coalesce(t.visible,false),'requested',coalesce(t.wants_public,false),'consent',t.consent_at)
 into answer from (values(owner)) z(x) left join sks_directory.registry r on r.user_id=z.x
 left join sks_directory.entries t on t.owner_id=z.x;
 return answer;
end $$;
create function public.sks_directory_rpc(op text, p jsonb, uid uuid, sid uuid, net text)
 returns jsonb language sql security invoker set search_path=''
 as $$ select sks_directory.dispatch(op,p,uid,sid,net) $$;
-- Invoke from a restricted database maintenance job. No scheduled tasks are installed here.
create function sks_directory.cleanup() returns void language sql security invoker set search_path='' as $$
 delete from sks_directory.road_cache where valid_to<=now();
 delete from sks_directory.limits where slot < floor(extract(epoch from now())/60)-60;
 delete from sks_directory.events where at_time < now()-interval '12 months';
$$;
revoke all on all tables in schema sks_directory from public,anon,authenticated,service_role;
revoke all on all sequences in schema sks_directory from public,anon,authenticated,service_role;
revoke execute on all functions in schema sks_directory from public,anon,authenticated,service_role;
revoke execute on function public.sks_directory_rpc(text,jsonb,uuid,uuid,text) from public,anon,authenticated;
grant execute on function sks_directory.dispatch(text,jsonb,uuid,uuid,text) to service_role;
grant execute on function public.sks_directory_rpc(text,jsonb,uuid,uuid,text) to service_role;
do $post$
begin
 if exists(select from sks_directory.cards) or not exists(select from sks_directory.runtime where id and state='paused' and not routing)
   or (select count(*) from pg_class where relnamespace='sks_directory'::regnamespace and relkind='r' and relrowsecurity)<>5
   or exists(select from pg_class t cross join (values('anon'),('authenticated'),('service_role')) as roles(n)
       where t.relnamespace='sks_directory'::regnamespace and t.relkind in ('r','v') and has_table_privilege(roles.n,t.oid,'select,insert,update,delete'))
   or has_function_privilege('anon','public.sks_directory_rpc(text,jsonb,uuid,uuid,text)','execute')
   or has_function_privilege('authenticated','public.sks_directory_rpc(text,jsonb,uuid,uuid,text)','execute')
   or not has_function_privilege('service_role','public.sks_directory_rpc(text,jsonb,uuid,uuid,text)','execute')
 then raise exception 'SKS directory: inconsistent state or privileges'; end if;
end $post$;
notify pgrst,'reload schema';
commit;
