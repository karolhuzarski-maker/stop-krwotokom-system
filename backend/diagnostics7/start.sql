do $begin$
declare t timestamptz:=clock_timestamp();
begin
 if exists(select from sks_diag7.pilot) or exists(select from cron.job where jobname='sks-diag-7d-v1') then
  raise exception 'Pilot already present';
 end if;
 insert into sks_diag7.pilot(began,deadline) values(t,t+interval '168 hours');
 perform cron.schedule('sks-diag-7d-v1','* * * * *','set statement_timeout=''10s''; select sks_diag7.tick();');
 perform sks_diag7.tick();
 if not exists(select from sks_diag7.pilot where runs=1) then raise exception 'First scan not committed'; end if;
end $begin$;