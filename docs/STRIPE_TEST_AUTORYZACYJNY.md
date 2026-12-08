# Test autoryzacyjny po wpłacie Stripe

Stripe przyjmuje wpłatę za wariant roczny albo trzyletni. Supabase zapisuje jedno zaproszenie i zlecenie maila w tej samej transakcji. Po potwierdzeniu odbioru wpłaty zaplanowane zadanie wysyła przez Resend link i 8-cyfrowy kod na adres ze Stripe Checkout. W portalu kod otwiera próbę powiązaną z tą wpłatą. Test ma 30 pytań, limit 45 minut od kliknięcia **Rozpocznij test** i próg zaliczenia 21/30. Nadanie uprawnień pozostaje decyzją organizatora.

## Uruchomienie w środowisku testowym

1. W testowym projekcie Supabase zastosuj `backend/007_stripe_exam.sql` i `backend/008_stripe_exam_reliability.sql` w tej kolejności. Skorzystaj z uprawnień Centrali SKS skonfigurowanych przez `003_centrala_sks.sql`. W `sks_exam_questions` dodaj zatwierdzone pytania z polami `prompt`, `choices` (tablica tekstów) i `correct_choice` (numer poprawnej odpowiedzi od 1). Test pobiera pierwsze 30 aktywnych pytań według kolejności dodania. Bank i klucz odpowiedzi przechowuj w Supabase.
2. Udostępnij `test-autoryzacyjny.html` z plikami portalu pod adresem środowiska testowego. W jego `portal-config.js` ustaw adres testowego projektu Supabase. `SKS_EXAM_URL` wpisz z dokładną domeną strony testu, łącznie z ewentualnym `www`.
3. Zweryfikuj domenę nadawcy w Resend i przygotuj klucz do wysyłania wiadomości. W Stripe Sandbox przygotuj dwa linki w PLN do płatności jednorazowych. Ich identyfikatory `plink_…` znajdziesz w szczegółach w Stripe.
4. W Supabase ustaw poniższe sekrety i wdróż funkcję poleceniem `supabase functions deploy sks-autoryzacja --project-ref <identyfikator-projektu-testowego>`. Funkcja weryfikuje podpisy Stripe i Resend, kod kandydata oraz sekret zadania wysyłki na odpowiednich ścieżkach.
5. W Stripe Workbench dodaj adres `https://<projekt>.supabase.co/functions/v1/sks-autoryzacja/stripe` jako endpoint zdarzeń typu snapshot. Wybierz `checkout.session.completed` i `checkout.session.async_payment_succeeded`. Klucz podpisu `whsec_…` z tego endpointu ustaw jako `STRIPE_WEBHOOK_SECRET`.
6. W Resend **Webhooks** podaj `https://<projekt>.supabase.co/functions/v1/sks-autoryzacja/resend`. Zaznacz `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.failed` i `email.suppressed`. Sekret podpisu tego webhooka zapisz jako `RESEND_WEBHOOK_SECRET`.
7. Włącz zadania w Supabase Cron według instrukcji poniżej. Wykonaj płatność testową dla obu wariantów. Sprawdź dostarczenie maila i wynik w **Centrala SKS → Zaproszenia do testu**. Przy powtórzeniu zdarzenia Stripe powinna pozostać jedna próba i jedno automatyczne zlecenie wysyłki.

| Sekret Supabase | Wartość |
| --- | --- |
| `SKS_STRIPE_LINK_1_YEAR` | Identyfikator `plink_…` płatności za wariant roczny |
| `SKS_STRIPE_LINK_3_YEARS` | Identyfikator `plink_…` płatności za wariant trzyletni |
| `STRIPE_WEBHOOK_SECRET` | Klucz `whsec_…` endpointu Stripe |
| `RESEND_API_KEY` | Klucz do wysyłki z Resend |
| `RESEND_WEBHOOK_SECRET` | Klucz `whsec_…` endpointu Resend |
| `SKS_EXAM_FROM` | Zweryfikowany nadawca, np. `Stop Krwotokom System <stop@h-core.edu.pl>` po potwierdzeniu domeny |
| `SKS_EXAM_URL` | Pełny adres strony `test-autoryzacyjny.html` |
| `SKS_EXAM_CODE_SECRET` | Stały losowy sekret o długości co najmniej 32 znaków, np. z `openssl rand -hex 32` |
| `SKS_EXAM_WORKER_SECRET` | Oddzielny losowy sekret o długości co najmniej 32 znaków dla zadania wysyłki |
| `SKS_STRIPE_LIVEMODE` | `false` dla testów. `true` po wdrożeniu z prawdziwymi identyfikatorami Stripe i podpisem webhooka |

W Stripe **After payment** może prowadzić do wspólnej strony z informacją „Sprawdź e-mail. Wyślemy Ci link i kod do testu”. Indywidualny adres trafi do kandydata pocztą. W przypadku opóźnionej metody płatności mail zostanie wysłany po jej potwierdzeniu.

## Zadania w Supabase Cron

Włącz rozszerzenia `pg_cron` i `pg_net`. W Supabase Vault zapisz pełny adres `https://<projekt>.supabase.co/functions/v1/sks-autoryzacja/mail-worker` pod nazwą `sks_exam_worker_url` oraz wartość `SKS_EXAM_WORKER_SECRET` pod nazwą `sks_exam_worker_secret`. Następnie wykonaj w SQL Editor poniższy skrypt w projekcie testowym.

```sql
select cron.schedule('sks-exam-mail', '* * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'sks_exam_worker_url'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-SKS-Worker-Secret',
      (select decrypted_secret from vault.decrypted_secrets where name = 'sks_exam_worker_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
$job$);

select cron.schedule('sks-exam-expiry', '* * * * *', $job$
  select public.sks_finish_expired_exam_attempts();
$job$);
```

## Obsługa zaproszeń i prób

Kontroluj kolejkę i dostarczenie w **Centrala SKS → Zaproszenia do testu**. Status **Przyjęty do wysyłki** informuje, że Resend zaakceptował zlecenie. Status **Dostarczony** oznacza, że wiadomość przyjął serwer odbiorcy. **Wyślij ponownie** dodaje ręczne zlecenie z tym samym linkiem i kodem. Przy statusie **Do sprawdzenia** potwierdź historię wiadomości w Resend przed kliknięciem. Automatyczne ponowienia kończą się przed wygaśnięciem ochrony Resend przed duplikatami. Zmiana nadawcy, adresu testu lub sekretu kodu w trakcie ponowień może wymagać sprawdzenia oczekujących zleceń. Zmiana `SKS_EXAM_CODE_SECRET` unieważni kody wysłane wcześniej.

Przycisk **Zakończ i wyślij test** wysyła najnowsze odpowiedzi bez czekania na starszy zapis. Serwer przyjmuje je w limicie 45 minut. Po upływie limitu zadanie w Supabase zapisuje wynik według ostatnich odpowiedzi zapisanych w czasie, również po zamknięciu karty. Sprawdź w próbie testowej słabe połączenie przed końcem limitu, wygaśnięcie przy zamkniętej karcie i odbity mail.
