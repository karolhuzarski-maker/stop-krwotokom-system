-- SKS. Zmiana zakresu ankiet dopiero po osobnym ustawieniu sks_qr.gate.everyone.
set local lock_timeout='2s';
set local statement_timeout='20s';
set local search_path=pg_catalog;

do $guard$
begin
 if not exists(select from sks_qr.gate where id and not everyone)
 or (select md5(prosrc) from pg_proc where oid='sks_qr.allowed(uuid)'::regprocedure) is distinct from '8068a143aacbaa3c514650da67ae8656'
 or (select md5(prosrc) from pg_proc where oid='sks_qr.sync_course()'::regprocedure) is distinct from '30ce2c620091151eee85d06e6ab37ca4'
 then raise exception 'Oczekiwano wersji pilotażowej ankiet';end if;
end $guard$;
alter table sks_qr.gate drop constraint gate_everyone_check;
comment on column sks_qr.gate.everyone is 'Dostęp dla aktywnych instruktorów. Po wyłączeniu działa tylko lista pilotażowa.';

-- Właściciel musi wciąż mieć aktywne uprawnienia, także w trakcie zbierania ocen.
create or replace function sks_qr.allowed(u uuid) returns boolean language sql stable set search_path='' as $f$
 select exists(
  select from sks_qr.gate g
    join public.instructor_access a on a.user_id=u
    join auth.users account on account.id=a.user_id
   where g.id and g.enabled
     and (g.everyone or exists(select from sks_qr.pilot t where t.owner=a.user_id))
     and a.enabled and nullif(btrim(a.instructor_id),'') is not null
     and a.valid_until>=(now() at time zone 'Europe/Warsaw')::date
     and account.deleted_at is null and account.is_anonymous is not true
     and (account.banned_until is null or account.banned_until<=now()))
$f$;

-- Przy pierwszym użyciu pobierz wyłącznie szkolenia właściciela, bez notatek.
-- Nie nadpisuj istniejących danych, w tym zapisanych formularzy i kodów.
create function sks_qr.seed_courses() returns trigger language plpgsql security invoker set search_path='' as $f$
begin
 if sks_qr.allowed(new.owner) then
  insert into sks_qr.courses(owner,item,data)
  select r.instructor_user_id,'s'||replace(r.id::text,'-',''),
    sks_qr.project(r)||'{"done":false,"attended":null}'::jsonb
  from public.sk_courses r where r.instructor_user_id=new.owner
  on conflict(owner,item) do nothing;
 end if;
 return null;
end $f$;
create trigger sks_qr_seed after insert on sks_qr.profiles for each row execute function sks_qr.seed_courses();

create or replace function sks_qr.sync_course() returns trigger language plpgsql security definer set search_path='' as $f$
declare
 u uuid:=coalesce(new.instructor_user_id,old.instructor_user_id); k text:='s'||replace(coalesce(new.id,old.id)::text,'-',''); x jsonb;
begin
 -- Synchronizuj aktywne konta i zachowaj spójność już utworzonej historii.
 if not exists(select from sks_qr.profiles where owner=u or (tg_op='UPDATE' and owner=old.instructor_user_id))
    and not sks_qr.allowed(u) then return null;end if;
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

revoke all on function sks_qr.allowed(uuid),sks_qr.seed_courses(),sks_qr.sync_course() from public,anon,authenticated,service_role;

do $check$
begin
 if exists(select from sks_qr.gate where everyone)
 or exists(select from pg_class t cross join (values('anon'),('authenticated')) as roles(n)
   where t.relnamespace='sks_qr'::regnamespace and t.relkind='r'
   and (not t.relrowsecurity or has_table_privilege(roles.n,t.oid,'select,insert,update,delete,truncate')))
 or has_function_privilege('anon','public.sks_qr_panel(text,jsonb)','execute')
 or not has_function_privilege('authenticated','public.sks_qr_panel(text,jsonb)','execute')
 or not has_function_privilege('anon','public.sks_qr_survey(text,jsonb)','execute')
 then raise exception 'Nieprawidłowy zakres dostępu do danych ankiet';end if;
end $check$;
