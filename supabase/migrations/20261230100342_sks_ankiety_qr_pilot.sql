-- SKS · Ankiety w Przyborniku · migracja transakcyjna, bez aktywacji
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=pg_catalog;
DO $pre$
begin
 if to_regnamespace('sks_qr') is not null or to_regnamespace('sks_kit33') is not null
   or exists(select from pg_proc where pronamespace='public'::regnamespace and proname in ('sks_qr_panel','sks_qr_survey')) then
   raise exception 'Kolizja z istniejącym modułem. Przerwano.'; end if;
 if to_regprocedure('public.portal_is_admin()') is null or to_regprocedure('public.portal_has_access()') is null
   or to_regprocedure('auth.uid()') is null or to_regprocedure('auth.jwt()') is null
   or to_regprocedure('extensions.gen_random_bytes(integer)') is null
   or not exists(select from pg_class where oid='public.sk_courses'::regclass and relrowsecurity) then
   raise exception 'Niekompletny schemat portalu'; end if;
 perform id,user_id,not_after from auth.sessions limit 0;
end $pre$;
LOCK TABLE public.sk_courses IN SHARE ROW EXCLUSIVE MODE;
DO $shape$
begin
 if (select array_agg(attname::text order by attnum) from pg_attribute where attrelid='public.sk_courses'::regclass and attnum>0 and not attisdropped)
    is distinct from array['id','instructor_user_id','training_date','location_name','participant_count','notes','created_at'] then
   raise exception 'Inna wersja rejestru szkoleń'; end if;
end $shape$;

create schema sks_qr;
revoke all on schema sks_qr from public,anon,authenticated,service_role;
create table sks_qr.gate (id boolean primary key check(id),enabled boolean not null default false,everyone boolean not null default false check(not everyone));
insert into sks_qr.gate(id) values(true);
create table sks_qr.pilot (owner uuid primary key references public.instructor_access(user_id) on delete cascade);

-- Uprawnienie można odebrać bez usuwania historii przypisanej do tożsamości.
create table sks_qr.profiles(
 owner uuid primary key references auth.users(id) on delete cascade,
 revision bigint not null default 0,
 settings jsonb not null default '{"org":{"name":"STOP KRWOTOKOM SYSTEM","address":"","email":"","days":90,"iod":"","logo":null},"files":[],"quals":[]}'
);
create table sks_qr.courses(
 owner uuid references sks_qr.profiles(owner) on delete cascade,
 item text check(item ~ '^s[a-f0-9]{32}$'), data jsonb not null, primary key(owner,item)
);
create table sks_qr.polls(
 owner uuid not null, item text not null, keycode text not null unique default translate(encode(extensions.gen_random_bytes(24),'base64'),'+/','-_'),
 alias uuid not null default gen_random_uuid(), cap int not null check(cap between 1 and 1000),
 form jsonb not null, state text not null default 'active' check(state in ('active','paused','closed')),
 deadline timestamptz not null default (now()+interval '20 minutes'),
 reason text not null default '',n int not null default 0 check(n between 0 and cap), totals int[] not null,
 comments text[] not null default '{}', shared boolean not null default false,
 primary key(owner,item), foreign key(owner,item) references sks_qr.courses(owner,item)
);
create table sks_qr.receipts(
 owner uuid not null,item text not null,request uuid not null, primary key(owner,item,request),
 foreign key(owner,item) references sks_qr.polls(owner,item) on delete cascade
);

create table sks_qr.budgets(slot integer primary key,minute bigint not null,hits integer not null);
alter table sks_qr.budgets enable row level security;
alter table sks_qr.gate enable row level security;
alter table sks_qr.pilot enable row level security;
alter table sks_qr.profiles enable row level security;
alter table sks_qr.courses enable row level security;
alter table sks_qr.polls enable row level security;
alter table sks_qr.receipts enable row level security;
revoke all on all tables in schema sks_qr from public,anon,authenticated,service_role;

create function sks_qr.allowed(u uuid) returns boolean language sql stable set search_path='' as $f$
 select exists(select from sks_qr.gate g join public.instructor_access a on a.user_id=u
   where g.id and g.enabled and not g.everyone and exists(select from sks_qr.pilot t where t.owner=u)
   and a.enabled and a.valid_until>=(now() at time zone 'Europe/Warsaw')::date)
$f$;
create function sks_qr.member(need_hq boolean) returns boolean language sql stable set search_path='' as $f$
 select auth.uid() is not null and sks_qr.allowed(auth.uid()) and public.portal_has_access()
 and (not need_hq or public.portal_is_admin())
 and exists(select from auth.sessions s where s.user_id=auth.uid() and s.id=(auth.jwt()->>'session_id')::uuid
   and (s.not_after is null or s.not_after>now()))
$f$;
create function sks_qr.project(r public.sk_courses) returns jsonb language sql stable set search_path='' as $f$
 select jsonb_build_object('id','s'||replace(r.id::text,'-',''),'date',r.training_date,'city',r.location_name,
 'count',r.participant_count,'kind','sks','title','Kurs STOP KRWOTOKOM SYSTEM','start','','end','')
$f$;
-- Wczytanie metadanych wyłącznie po dopisaniu danego konta do pilotażu.
create function sks_qr.pilot_init() returns trigger language plpgsql security definer set search_path='' as $f$
begin
 insert into sks_qr.profiles(owner) values(new.owner) on conflict do nothing;
 insert into sks_qr.courses as q(owner,item,data)
 select r.instructor_user_id,'s'||replace(r.id::text,'-',''),sks_qr.project(r)||'{"done":false,"attended":null}'::jsonb
 from public.sk_courses r where r.instructor_user_id=new.owner
 on conflict(owner,item) do update set data=q.data||excluded.data
 where not exists(select from sks_qr.polls p where p.owner=q.owner and p.item=q.item);
 delete from sks_qr.courses q where q.owner=new.owner
 and not exists(select from public.sk_courses r where r.instructor_user_id=q.owner and q.item='s'||replace(r.id::text,'-',''))
 and not exists(select from sks_qr.polls p where p.owner=q.owner and p.item=q.item);
 return null;
end $f$;
create trigger sks_qr_init after insert on sks_qr.pilot for each row execute function sks_qr.pilot_init();

create function sks_qr.sync_course() returns trigger language plpgsql security definer set search_path='' as $f$
declare
 u uuid:=coalesce(new.instructor_user_id,old.instructor_user_id); k text:='s'||replace(coalesce(new.id,old.id)::text,'-',''); x jsonb;
begin
 if not exists(select from sks_qr.pilot where owner=u or (tg_op='UPDATE' and owner=old.instructor_user_id)) then return null;end if;
 if tg_op='UPDATE' then
  if old.instructor_user_id is distinct from new.instructor_user_id or old.id is distinct from new.id then
   raise exception 'Zmiana właściciela lub identyfikatora wymaga osobnego przeniesienia';end if;
  if sks_qr.project(old)=sks_qr.project(new) then return null;end if;
 end if;
 if auth.uid() is not null and auth.uid()<>u then raise exception 'Nieprawidłowy właściciel' using errcode='42501';end if;
 insert into sks_qr.profiles(owner) values(u) on conflict do nothing;
 perform 1 from sks_qr.profiles where owner=u for update;
 if exists(select from sks_qr.polls where owner=u and item=k) then raise exception 'Wpis z ankietą jest chroniony.';end if;
 if tg_op='DELETE' then
   delete from sks_qr.courses where owner=u and item=k and data->>'kind'='sks';
 else
   x:=sks_qr.project(new);
   insert into sks_qr.courses as q(owner,item,data) values(u,k,x||'{"done":false,"attended":null}'::jsonb)
   on conflict(owner,item) do update set data=q.data||x where q.data->>'kind'='sks'
    and (not coalesce((q.data->>'done')::boolean,false) or ((q.data->>'attended')::int<=new.participant_count
        and new.training_date<=(now() at time zone 'Europe/Warsaw')::date));
   if not found then raise exception 'Sprawdź pojemność i termin szkolenia.';end if;
 end if;
 update sks_qr.profiles set revision=revision+1 where owner=u;
 return null;
end $f$;
create trigger sks_qr_course after insert or update or delete on public.sk_courses for each row execute function sks_qr.sync_course();


create function sks_qr.readpoll(p sks_qr.polls) returns jsonb language sql stable set search_path='' as $f$
 select jsonb_build_object('course',jsonb_build_object('id',p.item,'survey',p.form),
   'key',case when p.state<>'closed' then p.keycode else '' end,'n',p.n,'closed',p.state='closed',
   'shared',p.shared,'paused',p.state='paused' or (p.state='active' and p.deadline<=now()),
   'reason',case when p.state='active' and p.deadline<=now() then 'time' else p.reason end,
   'remaining',case when p.state='active' then greatest(0,floor(extract(epoch from (p.deadline-now()))*1000)) else 0 end,
   'averages',case when p.state='closed' and p.n>=5 then (select jsonb_agg(v::numeric/p.n order by i) from unnest(p.totals) with ordinality t(v,i)) end,
   'comments',case when p.state='closed' and p.n>=5 then (select coalesce(jsonb_agg(v order by v),'[]') from unnest(p.comments) v) end)
$f$;
create function sks_qr.validform(j jsonb) returns boolean language sql immutable set search_path='' as $f$
 select coalesce(jsonb_typeof(j)='object' and jsonb_typeof(j->'questions')='array'
 and length(btrim(j->>'title')) between 2 and 100 and jsonb_typeof(j->'title')='string'
 and jsonb_array_length(j->'questions') between 1 and 10
 and (select count(distinct lower(btrim(value#>>'{}'))) from jsonb_array_elements(j->'questions')
     where jsonb_typeof(value)='string' and length(btrim(value#>>'{}')) between 2 and 110 and (value#>>'{}') !~ '[<>[:cntrl:]]')=jsonb_array_length(j->'questions')
 and (j->>'intro' is null or jsonb_typeof(j->'intro')='string')
 and (j->>'openQuestion' is null or jsonb_typeof(j->'openQuestion')='string')
 and coalesce(length(j->>'openQuestion'),0)<=150 and coalesce(length(j->>'intro'),0)<=260
 and coalesce(j->>'intro','')||coalesce(j->>'openQuestion','')||(j->>'title') !~ '[<>[:cntrl:]]'
 and (j->>'logo' is null or (jsonb_typeof(j#>'{logo,data}')='string' and length(j#>>'{logo,data}') between 8 and 600000 and j#>>'{logo,data}' ~ '^/9j/[a-zA-Z0-9+/]*={0,2}$'))
 and length(j::text)<620000,false)
$f$;
-- W tym pilotażu wolno zapisać tylko formularz własnego wpisu SKS.
-- Rejestr i notatki pozostają obsługiwane przez dotychczasowe zasady portalu.
create function sks_qr.save_profile(u uuid,b jsonb) returns bigint language plpgsql set search_path='' as $f$
declare k text:=b->>'id'; form jsonb:=b->'survey'; nr bigint;
begin
 if auth.uid() is distinct from u or not sks_qr.member(false) then raise insufficient_privilege;end if;
 if jsonb_typeof(b) is distinct from 'object' or b-array['id','survey','revision']<>'{}'::jsonb
  or not sks_qr.validform(form) or form-array['title','intro','questions','openQuestion','logo']<>'{}'::jsonb
 then raise exception 'Sprawdź tytuł, pytania i logo ankiety.';end if;
 if form->>'logo' is not null and ((form->'logo')-array['data','w','h']<>'{}'::jsonb
    or coalesce((form#>>'{logo,w}')::int,0) not between 1 and 2048
    or coalesce((form#>>'{logo,h}')::int,0) not between 1 and 2048)
 then raise exception 'Sprawdź logo ankiety.';end if;
 select revision into strict nr from sks_qr.profiles where owner=u for update;
 if nr is distinct from (b->>'revision')::bigint then raise exception 'Dane zmieniono w innej karcie. Odśwież Przybornik.';end if;
 if exists(select from sks_qr.polls where owner=u and item=k) then raise exception 'Ankieta już wystartowała. Otwórz historię kodów.';end if;
 update sks_qr.courses set data=jsonb_set(data,'{survey}',form,true) where owner=u and item=k and data->>'kind'='sks';
 if not found then raise exception 'Nie znaleziono szkolenia.';end if;
 update sks_qr.profiles set revision=revision+1 where owner=u returning revision into nr;
 return nr;
end $f$;
create function sks_qr.api(op text,b jsonb) returns jsonb language plpgsql security definer set search_path='' as $f$
declare
 u uuid:=auth.uid(); k text:=b->>'id'; j jsonb; form jsonb; g sks_qr.polls; maxn int;
begin
 if op='access' then return jsonb_build_object('enabled',coalesce(sks_qr.member(false),false));end if;
 if u is null or not sks_qr.member(false) then raise exception 'Sesja wygasła lub brak dostępu' using errcode='42501';end if;
 if op='central' then
   if not sks_qr.member(true) then raise exception 'Brak uprawnień Centrali' using errcode='42501';end if;
   -- Jednoznaczne powiązanie przez UUID, również dla dwóch grup tego samego dnia.
   return (select coalesce(jsonb_agg(jsonb_build_object('course_id',r.id,'n',p.n,
       'avg',(select round(avg(x)::numeric/p.n,2) from unnest(p.totals) x))
       order by r.training_date desc,r.id),'[]'::jsonb)
     from public.sk_courses r join sks_qr.polls p on p.owner=r.instructor_user_id
       and p.item='s'||replace(r.id::text,'-','')
     where p.shared and p.state='closed' and p.n>=5 and sks_qr.allowed(p.owner));
 end if;
 insert into sks_qr.profiles(owner) values(u) on conflict do nothing;
 if op='load' then
   return (select p.settings||jsonb_build_object('revision',p.revision,'items',(select coalesce(jsonb_agg(c.data order by c.data->>'date' desc,c.item),'[]') from sks_qr.courses c where c.owner=u),
   'sessions',(select coalesce(jsonb_agg(sks_qr.readpoll(a)),'[]') from sks_qr.polls a where a.owner=u)) from sks_qr.profiles p where p.owner=u);
 elsif op='save' then return jsonb_build_object('revision',sks_qr.save_profile(u,b));
 elsif op='list' then
   return jsonb_build_object('items',(select coalesce(jsonb_agg(sks_qr.readpoll(a)-'course'||jsonb_build_object('course',jsonb_build_object('id',a.item))),'[]')
    from sks_qr.polls a where a.owner=u and a.item in (select jsonb_array_elements_text(b->'ids'))));
 end if;
 perform 1 from sks_qr.profiles where owner=u for update;
 if not found then raise exception 'Brak profilu';end if;
 select data into j from sks_qr.courses where owner=u and item=k;
 if j is null then raise exception 'Nie znaleziono szkolenia';end if;
 select * into g from sks_qr.polls where owner=u and item=k for update;
 if op='open' then
   if not found then
     if (b->>'revision')::bigint is distinct from (select revision from sks_qr.profiles where owner=u) then
       raise exception 'Zmieniono szkolenie lub ankietę. Wczytaj dane ponownie.';end if;
     form=j->'survey';
     if not sks_qr.validform(form) then raise exception 'Sprawdź pytania, tytuł i logo ankiety';end if;
     maxn=case when (j->>'done')::boolean then (j->>'attended')::int else (j->>'count')::int end;
     insert into sks_qr.polls(owner,item,cap,form,totals)
      values(u,k,maxn,form,array_fill(0,array[jsonb_array_length(form->'questions')])) returning * into g;
   end if;
 elsif not found then raise exception 'Brak ankiety';
 elsif op='share' then
   if j->>'kind'<>'sks' or g.state<>'closed' or g.n<5 or jsonb_typeof(b->'allow') is distinct from 'boolean' then raise exception 'Brak możliwości udostępnienia';end if;
   update sks_qr.polls set shared=(b->>'allow')::boolean where owner=u and item=k returning * into g;
 elsif op='close' then
   if g.state<>'closed' then
    update sks_qr.polls set state='closed',reason='manual',totals=case when n>=5 then totals else '{}' end,comments=case when n>=5 then comments else '{}' end where owner=u and item=k returning * into g;
   end if;
 elsif op in ('pause','resume') then
   if g.state='closed' then raise exception 'Ankieta zamknięta';end if;
   if op='pause' then update sks_qr.polls set state='paused',reason='pause' where owner=u and item=k returning * into g;
   elsif g.state='paused' or g.deadline<=now() then
    update sks_qr.polls set state='active',reason='',deadline=clock_timestamp()+interval '20 minutes' where owner=u and item=k returning * into g;
   end if;
 else raise exception 'Operacja niedostępna';end if;
 return sks_qr.readpoll(g);
end $f$;

create function sks_qr.participant(code text,b jsonb) returns jsonb language plpgsql security invoker set search_path='' as $f$
declare
 p sks_qr.polls; j jsonb; req uuid; scores int[]; note text; finish boolean;
begin
 -- Ten punkt służy wyłącznie posiadaczom losowego kodu grupy. Nie pobiera tożsamości uczestnika.
 if jsonb_typeof(b) is distinct from 'object' or code is null or code !~ '^[A-Za-z0-9_-]{32}$' or length(b::text)>5000
  or b-array['request','lookup','scores','comment']<>'{}'::jsonb then raise exception 'Nieprawidłowy kod lub formularz.';end if;
 select * into p from sks_qr.polls where keycode=code for update;
 if not found or not sks_qr.allowed(p.owner)
 then raise exception 'Nie znaleziono aktywnej ankiety.';end if;
 if b ? 'request' then
   if jsonb_typeof(b->'request')<>'string' or coalesce(b->>'request','') !~ '^[0-9a-f]{32}$' then raise exception 'Nieprawidłowe ponowienie';end if;
   req=(b->>'request')::uuid;
   if exists(select from sks_qr.receipts where owner=p.owner and item=p.item and request=req) then return '{"ok":true,"duplicate":true}';end if;
 end if;
 -- Kontrola wcześniejszego odbioru po przerwaniu połączenia. Bez nowego głosu.
 if b ? 'lookup' then
   if req is null or b->'lookup' is distinct from 'true'::jsonb or b ?| array['scores','comment'] then raise exception 'Sprawdź numer potwierdzenia.';end if;
   return '{"ok":false,"duplicate":false}';
 end if;
 if p.state='closed' then raise exception 'Ta ankieta została zamknięta.';end if;
 if p.state='paused' or p.deadline<=clock_timestamp() then raise exception 'Ankieta jest wstrzymana. Po wznowieniu spróbuj ponownie.';end if;
 if b='{}' then
   select data into j from sks_qr.courses where owner=p.owner and item=p.item;
   return jsonb_build_object('alias',p.alias,'date',j->'date','start',coalesce(nullif(j->>'start',''),'bez podanej godziny'),'end',j->'end','city',j->'city',
    'title',p.form->'title','questions',p.form->'questions','intro',p.form->'intro','openQuestion',p.form->'openQuestion',
    'logo',case when p.form->>'logo' is not null then jsonb_build_object('data',p.form#>>'{logo,data}') end);
 end if;
 if req is null or jsonb_typeof(b->'scores') is distinct from 'array' then raise exception 'Zaznacz wszystkie oceny od 1 do 5.';end if;
 if jsonb_array_length(b->'scores')<>cardinality(p.totals)
  or exists(select from jsonb_array_elements(b->'scores') v where jsonb_typeof(v)<>'number' or v::text !~ '^[1-5]$') then
    raise exception 'Zaznacz wszystkie oceny od 1 do 5.';end if;
 note=btrim(coalesce(b->>'comment',''));
 if length(note)>500 or (b?'comment' and jsonb_typeof(b->'comment')<>'string') or (note<>'' and coalesce(p.form->>'openQuestion','')='') then raise exception 'Sprawdź treść sugestii.';end if;
 select array_agg(v::int order by seq) into scores from jsonb_array_elements_text(b->'scores') with ordinality vote(v,seq);
 insert into sks_qr.receipts values(p.owner,p.item,req);
 finish=p.n+1>=p.cap;
 update sks_qr.polls set n=n+1,state=case when finish then 'closed' else 'active' end, reason=case when finish then 'full' else '' end,
 totals=case when finish and p.cap<5 then '{}' else array(select a+d from unnest(p.totals,scores) as z(a,d)) end,
 comments=case when finish and p.cap<5 then '{}' when note<>'' then array_append(comments,note) else comments end
 where owner=p.owner and item=p.item;
 return '{"ok":true,"duplicate":false}';
end $f$;

-- Ograniczony licznik minutowy, bez IP, danych urządzenia i tekstu kodu.
create function sks_qr.throttle(b int, lim int) returns boolean language plpgsql set search_path='' as $f$
declare m bigint:=floor(extract(epoch from clock_timestamp())/60);
begin
 insert into sks_qr.budgets as q(slot,minute,hits) values(b,m,1)
 on conflict(slot) do update set minute=m,hits=case when q.minute=m then q.hits+1 else 1 end
 where q.minute<>m or q.hits<lim;
 return found;
end $f$;
create function sks_qr.accept(code text,packet jsonb) returns jsonb language plpgsql security definer set search_path='' as $f$
begin
 perform set_config('response.headers','[{"Cache-Control":"no-store"}]',true);
 if not sks_qr.throttle(-1,3600) or not sks_qr.throttle(hashtext(left(coalesce(code,''),40)) & 4095,600) then
  perform set_config('response.status','429',true);
  perform set_config('response.headers','[{"Retry-After":"60"},{"Cache-Control":"no-store"}]',true);
  return jsonb_build_object('code','429','message','Zbyt wiele prób. Spróbuj za minutę.');
 end if;
 begin
  return sks_qr.participant(code,packet);
 exception when raise_exception then
  perform set_config('response.status','400',true);
  return jsonb_build_object('code','P0001','message',sqlerrm);
 end;
end $f$;

create function public.sks_qr_panel(op text,body jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $f$
 select sks_qr.api(op,body)
$f$;
create function public.sks_qr_survey(code text,packet jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $f$
 select sks_qr.accept(code,packet)
$f$;
revoke all on all functions in schema sks_qr from public,anon,authenticated,service_role;
revoke all on function public.sks_qr_panel(text,jsonb),public.sks_qr_survey(text,jsonb) from public,anon,authenticated,service_role;
grant usage on schema sks_qr to authenticated,anon;
grant execute on function public.sks_qr_panel(text,jsonb),sks_qr.api(text,jsonb) to authenticated;
grant execute on function public.sks_qr_survey(text,jsonb),sks_qr.accept(text,jsonb) to anon,authenticated;

DO $check$
begin
 if exists(select from sks_qr.polls) or exists(select from sks_qr.receipts) or exists(select from sks_qr.gate where enabled or everyone)
 or exists(select from sks_qr.profiles) or exists(select from sks_qr.courses) or exists(select from sks_qr.pilot)
 or exists(select from pg_class c where c.relnamespace='sks_qr'::regnamespace and c.relkind='r'
 and (not c.relrowsecurity or has_table_privilege('anon',c.oid,'select,insert,update,delete') or has_table_privilege('authenticated',c.oid,'select,insert,update,delete')))
 or has_function_privilege('anon','public.sks_qr_panel(text,jsonb)','execute')
 or has_function_privilege('anon','sks_qr.participant(text,jsonb)','execute')
 then raise exception 'Nieprawidłowy wynik migracji'; end if;
end $check$;
NOTIFY pgrst,'reload schema';
