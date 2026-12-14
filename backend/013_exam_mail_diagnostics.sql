-- Apply after 010. Return only fixed descriptions from the protected admin RPC.
-- Keep the provider response and diagnostic labels out of the public interface.
begin;
create or replace function public.portal_admin_exam_overview(p_email text default '') returns jsonb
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
        i.attempt_no,i.past_results,
        public.sks_exam_retry_at(i.finished_at,i.correct_count,i.attempt_no) as retry_at,
        coalesce(clock_timestamp()>=public.sks_exam_retry_at(i.finished_at,i.correct_count,i.attempt_no),false) as can_retry,
        m.status as mail_status,m.created_at as mailed_at,
        case
          when m.status='bounced' then 'Serwer odbiorcy odrzucił wiadomość. Sprawdź adres kandydata.'
          when m.status='suppressed' then 'Resend wstrzymał wysyłkę na ten adres. Sprawdź listę blokad w Resend.'
          when m.status='review' and m.last_error='retry_window_expired' then 'Minął czas automatycznych ponowień. Sprawdź w Resend, czy wiadomość dotarła.'
          when m.status='review' then 'Brak pewności, czy Resend przyjął wiadomość. Sprawdź historię przed ponowieniem.'
          when m.status='pending' and m.last_error is not null then 'Przejściowy problem z wysyłką. System ponowi próbę automatycznie.'
          when m.status='failed' then case
            when m.last_error='validation_error_test_domain' then 'Wysyłka z testowej domeny resend.dev była możliwa tylko do właściciela konta. Przed ponowieniem zweryfikuj domenę w Resend i zmień nadawcę.'
            when m.last_error='validation_error_unverified_domain' then 'Resend nie potwierdził domeny nadawcy. Sprawdź rekordy DNS i status domeny.'
            when m.last_error in ('missing_api_key','invalid_api_key','restricted_api_key','suspended_api_key','invalid_permission','resend_http_401') then 'Resend odmówił dostępu. Sprawdź klucz API i jego uprawnienia do wysyłki.'
            when m.last_error in ('daily_quota_exceeded','monthly_quota_exceeded') then 'Wyczerpano limit wysyłki w Resend. Sprawdź dostępny limit przed ponowieniem.'
            when m.last_error in ('invalid_from_address','invalid_sender') then 'Resend odrzucił adres nadawcy. Sprawdź jego format i domenę.'
            when m.last_error in ('invalid_to_address','invalid_recipient') then 'Resend odrzucił adres odbiorcy. Sprawdź adres kandydata.'
            when m.last_error='validation_error' then 'Resend odrzucił dane wiadomości. Sprawdź nadawcę, adres odbiorcy i szczegóły w logach Resend.'
            else 'Sprawdź szczegóły w logach Resend przed ponowieniem wysyłki.'
          end
        end as mail_error_pl,
        (select count(*) from public.sks_exam_payment_review x where x.invitation_id=i.id and x.resolved_at is null) as conflicts
      from public.sks_exam_invitations i left join lateral
        (select status,created_at,last_error from public.sks_exam_email_jobs j where j.invitation_id=i.id order by created_at desc,id desc limit 1) m on true
      where strpos(lower(i.candidate_email),lower(btrim(coalesce(p_email,''))))>0
        and (not i.pilot or (i.invited_by=auth.uid() and lower(i.candidate_email)=owner_email))
      order by i.created_at desc,i.id desc limit 100
    ) r),'[]'::jsonb));
end $$;
revoke all on function public.portal_admin_exam_overview(text) from public,anon;
grant execute on function public.portal_admin_exam_overview(text) to authenticated;
commit;
