# Zaproszenia do egzaminu SKS

## Pilotaż w Centrali

Po migracjach 009 i 010 jedyną osobą, która może utworzyć próbę, jest administrator Centrali z potwierdzonym adresem. Baza pobiera właściciela z `portal_admins` i sprawdza jego tożsamość w Supabase Auth. Domyślne ustawienia to `mode='pilot'` i `mail_enabled=false`. Na tym etapie nie trzeba konfigurować Stripe, poczty ani zadań cyklicznych.

1. Zaloguj się do Centrali SKS. W sekcji **Zaproszenia do egzaminu** wybierz **Utwórz próbę**.
2. Wybierz **Otwórz mój test** w tej samej przeglądarce. Sam adres nie wystarczy do otwarcia próby na innym koncie.
3. Wybierz **Najpierw przejrzyj materiały**, aby przejść do lekcji bez uruchamiania czasu. Kiedy będziesz gotowy, kliknij **Rozpocznij test**. Od tego momentu masz 45 minut na 30 pytań. Zaliczenie wymaga 21 poprawnych odpowiedzi. Jeśli zamkniesz kartę, wróć przez Centralę. Po upływie czasu odświeżenie listy rozliczy zapisane odpowiedzi również wtedy, gdy karta testu była zamknięta.
4. Po zakończeniu w Centrali wybierz **Odśwież**. Próby pilotażowe nie przyznają uprawnień. Zatwierdź treść pytań i klucz przed zaproszeniem pierwszego kandydata.

## Poprawki i nauka

Każde zaproszenie obejmuje najwyżej trzy podejścia. Po niezaliczeniu egzaminu pierwszą poprawkę można rozpocząć od razu. Druga poprawka otwiera się po 168 godzinach od niezaliczenia pierwszej poprawki. Przy wygaśnięciu czasu serwer liczy przerwę od końca limitu 45 minut. Termin wyświetla się według czasu polskiego. Po zaliczeniu lub wykorzystaniu trzech podejść kolejne podejście w ramach tego zaproszenia jest zablokowane.

Kandydat wraca przez oryginalny link i kod, właściciel w pilotażu przez Centralę. Poprawki nie wymagają dodatkowej wpłaty ani nowego zaproszenia. Otwarcie wyniku, materiałów lub odświeżenie dostępności nie uruchamia kolejnej próby. Każda poprawka zaczyna się po kliknięciu odpowiedniego przycisku i ma własne 45 minut. W Centrali widać dotychczasowe wyniki i termin poprawki. Kolejna wpłata na adres z dostępną lub oczekującą poprawką wymaga sprawdzenia.

Po migracji 010 dodaj zatwierdzony materiał do pojedynczego wiersza w tabeli `public.sks_exam_study` w prywatnym środowisku. Przeglądarka pobiera pole `material` po weryfikacji dostępu, przed startem albo po zakończeniu podejścia. Treść zawiera `title`, `intro`, `sections` i `sources`. Każda lekcja zawiera `title`, `lead`, `steps`, `focus` i `cases`. Materiały i bank egzaminacyjny przechowuj osobno. Sprawdź opracowanie przed udostępnieniem kandydatom.

## Tryby i kolejność uruchomienia

Tryb zmienia administrator bazy w jedynym wierszu `public.sks_exam_control`. Nie udostępniaj tej tabeli w przeglądarce. Migracje uruchamia się jednokrotnie. Po wersji 008 wykonaj kolejno migracje 009 i 010. Po wersji 009 wykonaj tylko migrację 010.

| Tryb | Dostęp i działanie |
| --- | --- |
| `pilot` | Próby właściciela. Po odrębnym uruchomieniu poczty można testować wysyłkę wyłącznie na jego potwierdzony adres. Akceptowane są wyłącznie sesje Stripe Sandbox tego właściciela. |
| `manual` | Po włączeniu poczty administrator wybiera wariant, wpisuje adres, wskazuje przelew, gotówkę lub zwolnienie z opłaty i potwierdza **Zaproś do egzaminu**. |
| `live` | Oprócz zaproszeń ręcznych działają uzgodnione płatności Stripe. Zapłacona sesja za 250 zł (rok) lub 500 zł (3 lata) z jednego z dwóch skonfigurowanych linków zleca wysyłkę. Zmiana cen wymaga aktualizacji i testu funkcji Edge. |
| `off` | Zatrzymuje nowe zaproszenia i pobieranie kolejnych wiadomości z kolejki. Nie wycofuje wysłanej poczty ani rozpoczętych prób kandydatów. |

W celu sprawdzenia poczty najpierw przygotuj konfigurację poniżej, zachowując `pilot` i `mail_enabled=false`. Zweryfikuj, że zadanie wywołuje funkcję i aktualizuje `worker_seen_at`. Po odrębnej decyzji o próbie poczty włącz `mail_enabled` wyłącznie w trybie `pilot`. Wysyłka na adres właściciela wymaga potwierdzenia. Przed przejściem do kolejnego trybu zakończ otwarte próby testowe, sprawdź zaległe wiadomości i wyłącz testowe linki. W razie problemów ustaw `mode='off'` oraz `mail_enabled=false` i wstrzymaj przyjmowanie płatności za ten produkt w Stripe.

Po uruchomieniu automatyzacji Supabase zapisuje zaproszenie i zlecenie maila w jednej transakcji. Zadanie co minutę przekazuje do Resend indywidualny link i 8-cyfrowy kod. Czas dostarczenia zależy także od serwera odbiorcy. Ponowna obsługa tej samej sesji Stripe nie tworzy drugiej próby. Druga odrębna wpłata na adres z otwartym egzaminem wymaga sprawdzenia w Centrali i w Stripe. Nadanie uprawnień pozostaje decyzją organizatora.

## Uruchomienie w środowisku testowym

1. W testowym projekcie Supabase zastosuj `backend/007_stripe_exam.sql`, `backend/008_stripe_exam_reliability.sql`, `backend/009_exam_invitations.sql` i `backend/010_exam_retakes.sql` w tej kolejności. Skorzystaj z uprawnień Centrali SKS skonfigurowanych przez `003_centrala_sks.sql`. W `sks_exam_questions` dodaj zatwierdzone pytania z polami `prompt`, `choices` (tablica tekstów) i `correct_choice` (numer poprawnej odpowiedzi od 1). Każde podejście losuje 30 aktywnych pytań i miesza warianty odpowiedzi. Przy dokładnie 30 pytaniach zmienia się tylko kolejność. Treść wariantów musi być niezależna od ich pozycji. Bank i klucz odpowiedzi przechowuj w Supabase.
2. Udostępnij `test-autoryzacyjny.html` z plikami portalu pod adresem środowiska testowego. W jego `portal-config.js` ustaw adres testowego projektu Supabase. `SKS_EXAM_URL` wpisz z dokładną domeną strony testu, łącznie z ewentualnym `www`.
3. Zweryfikuj domenę nadawcy w Resend i przygotuj klucz do wysyłania wiadomości. W Stripe Sandbox przygotuj dwa linki w PLN do płatności jednorazowych. Ich identyfikatory `plink_…` znajdziesz w szczegółach w Stripe.
4. W Supabase ustaw poniższe sekrety i wdróż funkcję poleceniem `supabase functions deploy sks-autoryzacja --project-ref <identyfikator-projektu-testowego>`. Funkcja weryfikuje podpisy Stripe i Resend, kod kandydata oraz sekret zadania wysyłki na odpowiednich ścieżkach.
5. W Stripe Workbench dodaj adres `https://<projekt>.supabase.co/functions/v1/sks-autoryzacja/stripe` jako endpoint zdarzeń typu snapshot. Wybierz `checkout.session.completed` i `checkout.session.async_payment_succeeded`. Klucz podpisu `whsec_…` z tego endpointu ustaw jako `STRIPE_WEBHOOK_SECRET`.
6. W Resend **Webhooks** podaj `https://<projekt>.supabase.co/functions/v1/sks-autoryzacja/resend`. Zaznacz `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.failed` i `email.suppressed`. Sekret podpisu tego webhooka zapisz jako `RESEND_WEBHOOK_SECRET`.
7. Włącz zadania w Supabase Cron według instrukcji poniżej. Po osobnym włączeniu wysyłki do właściciela wykonaj dla niego płatność testową dla obu wariantów. Przed sprawdzeniem drugiego wariantu zalicz egzamin albo wykorzystaj oba podejścia poprawkowe dla pierwszego wariantu. Sprawdź dostarczenie maila i wynik w **Centrala SKS → Zaproszenia do egzaminu**. Przy powtórzeniu zdarzenia Stripe powinna pozostać jedna próba i jedno automatyczne zlecenie wysyłki.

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

## Ręczne zaproszenie bez płatności

W trybie `manual` administrator wybiera **Centrala SKS → Zaproszenia do egzaminu**. Wpisuje e-mail, wybiera rok lub trzy lata, a w polu rozliczenia zaznacza **Bez opłaty**. Po kliknięciu **Zaproś do egzaminu** sprawdza jeszcze raz adres i potwierdza wysyłkę. Zaliczenie pojawia się w sekcji **Zdane egzaminy**. Samo zaproszenie i rozwiązanie testu nie zmieniają licencji instruktora.

Ten tryb wymaga poczty i działającego zadania kolejki. Nie wymaga uruchomienia Stripe. Przed zmianą sprawdź liczbę aktywnych pytań, materiały i brak oczekujących zleceń. Przy wyłączonej wysyłce wywołanie zadania aktualizuje tylko czas ostatniego kontaktu. Po potwierdzeniu ustawień odśwież stronę Centrali. W przypadku braku webhooka dostarczenia sprawdzaj pocztę bezpośrednio w Resend.

## Zadania w Supabase Cron

Włącz rozszerzenia `pg_cron` i `pg_net`. W Supabase Vault zapisz pełny adres `https://<projekt>.supabase.co/functions/v1/sks-autoryzacja/mail-worker` pod nazwą `sks_exam_worker_url` oraz wartość `SKS_EXAM_WORKER_SECRET` pod nazwą `sks_exam_worker_secret`. Następnie wykonaj w SQL Editor poniższy skrypt w projekcie testowym.

Wersja z podpisem wymaga rozszerzenia `pgcrypto` w schemacie `extensions`. Stały klucz pozostaje w magazynach serwera. Do kolejki HTTP trafia tylko podpis ważny przez minutę. Funkcja odrzuca stary nagłówek ze stałym kluczem. Wdrażaj harmonogram i funkcję łącznie, przy wyłączonej poczcie.

```sql
select cron.schedule('sks-exam-mail', '* * * * *', $job$
  with stamp as (select floor(extract(epoch from now()))::bigint::text as ts)
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'sks_exam_worker_url'),
    headers := jsonb_build_object('Content-Type', 'application/json',
      'X-SKS-Worker-Time',ts, 'X-SKS-Worker-Signature',
      encode(extensions.hmac('sks-exam-mail-v1:'||ts,
        (select decrypted_secret from vault.decrypted_secrets where name='sks_exam_worker_secret'),'sha256'),'hex')),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  ) from stamp;
$job$);

select cron.schedule('sks-exam-expiry', '* * * * *', $job$
  select public.sks_finish_expired_exam_attempts();
$job$);
```

## Obsługa zaproszeń i prób

Kontroluj kolejkę i dostarczenie w **Centrala SKS → Zaproszenia do egzaminu**. Status **Przyjęto do wysyłki** informuje, że Resend zaakceptował zlecenie. Status **Dostarczono** oznacza, że wiadomość przyjął serwer odbiorcy. **Wyślij ponownie** dodaje ręczne zlecenie z tym samym linkiem i kodem. Przy statusie **Do sprawdzenia** potwierdź historię wiadomości w Resend przed kliknięciem. Automatyczne ponowienia kończą się przed wygaśnięciem ochrony Resend przed duplikatami. Zmiana nadawcy, adresu testu lub sekretu kodu w trakcie ponowień może wymagać sprawdzenia oczekujących zleceń. Zmiana `SKS_EXAM_CODE_SECRET` unieważni kody wysłane wcześniej.

Przycisk **Zakończ i wyślij test** wysyła najnowsze odpowiedzi bez czekania na starszy zapis. Serwer przyjmuje je w limicie 45 minut. Po upływie limitu zadanie w Supabase zapisuje wynik według ostatnich odpowiedzi zapisanych w czasie, również po zamknięciu karty. Sprawdź w próbie testowej słabe połączenie przed końcem limitu, wygaśnięcie przy zamkniętej karcie i odbity mail.
