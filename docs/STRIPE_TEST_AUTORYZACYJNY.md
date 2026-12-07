# Test autoryzacyjny po wpłacie Stripe

Stripe przyjmuje wpłatę za wariant roczny albo trzyletni. Funkcja Supabase zapisuje jedno zaproszenie dla sesji płatności i wysyła link oraz 8-cyfrowy kod przez Resend na adres podany w Stripe Checkout. W portalu kod otwiera próbę powiązaną z tą wpłatą. Test ma 30 pytań, limit 45 minut od kliknięcia **Rozpocznij test** i próg zaliczenia 21/30. Nadanie uprawnień pozostaje decyzją organizatora.

## Uruchomienie w środowisku testowym

1. Zastosuj `backend/007_stripe_exam.sql` w testowym projekcie Supabase. W `sks_exam_questions` dodaj zatwierdzone pytania z polami `prompt`, `choices` (tablica tekstów) i `correct_choice` (numer poprawnej odpowiedzi od 1). Test otworzy się po dodaniu co najmniej 30 aktywnych pytań. Pobiera pierwsze 30 według kolejności dodania. Bank i klucz odpowiedzi przechowuj w Supabase.
2. Udostępnij `test-autoryzacyjny.html` z plikami portalu pod adresem środowiska testowego. W jego `portal-config.js` ustaw adres testowego projektu Supabase. `SKS_EXAM_URL` wpisz z dokładną domeną strony testu, łącznie z ewentualnym `www`.
3. Zweryfikuj domenę nadawcy w Resend i przygotuj klucz do wysyłania wiadomości. W Stripe Sandbox przygotuj dwa linki w PLN do płatności jednorazowych. Ich identyfikatory `plink_…` znajdziesz w szczegółach w Stripe.
4. W Supabase ustaw poniższe sekrety i wdróż funkcję poleceniem `supabase functions deploy sks-autoryzacja --project-ref <identyfikator-projektu-testowego>`. W ustawieniach funkcji bramka JWT jest wyłączona dla webhooka Stripe. Funkcja sprawdza jego podpis, a na ścieżce kandydata weryfikuje kod zaproszenia.
5. W Stripe Workbench dodaj adres `https://<projekt>.supabase.co/functions/v1/sks-autoryzacja/stripe` jako endpoint zdarzeń typu snapshot. Wybierz `checkout.session.completed` i `checkout.session.async_payment_succeeded`. Klucz podpisu `whsec_…` z tego endpointu ustaw jako `STRIPE_WEBHOOK_SECRET`.
6. Wykonaj płatność testową przez jeden z dwóch linków i otwórz mail na adresie, który kontrolujesz. Po zapisaniu wyniku sprawdź zgłoszenie w tabeli `sks_exam_invitations`. Ponowne dostarczenie zdarzenia Stripe powinno zachować ten sam wiersz i zaproszenie.

| Sekret Supabase | Wartość |
| --- | --- |
| `SKS_STRIPE_LINK_1_YEAR` | Identyfikator `plink_…` płatności za wariant roczny |
| `SKS_STRIPE_LINK_3_YEARS` | Identyfikator `plink_…` płatności za wariant trzyletni |
| `STRIPE_WEBHOOK_SECRET` | Klucz `whsec_…` endpointu Stripe |
| `RESEND_API_KEY` | Klucz do wysyłki z Resend |
| `SKS_EXAM_FROM` | Zweryfikowany nadawca, np. `Stop Krwotokom System <stop@h-core.edu.pl>` po potwierdzeniu domeny |
| `SKS_EXAM_URL` | Pełny adres strony `test-autoryzacyjny.html` |
| `SKS_EXAM_CODE_SECRET` | Stały losowy sekret o długości co najmniej 32 znaków, np. z `openssl rand -hex 32` |
| `SKS_STRIPE_LIVEMODE` | `false` dla testów. `true` po wdrożeniu z prawdziwymi identyfikatorami Stripe i podpisem webhooka |

W Stripe **After payment** może prowadzić do wspólnej strony z informacją „Sprawdź e-mail. Wyślemy Ci link i kod do testu”. Indywidualny adres trafi do kandydata pocztą. W przypadku opóźnionej metody płatności mail zostanie wysłany po jej potwierdzeniu.

W Supabase wynik jest zapisany w `correct_count` przy `candidate_email`, `licence_years` i `finished_at`. Odpowiedzi zapisują się podczas testu. Jeśli kandydat zamknie stronę, wynik zapisze się po ponownym otwarciu linku lub wysłaniu testu po czasie, według ostatniego zapisu w limicie. Zmiana `SKS_EXAM_CODE_SECRET` unieważni kody wysłane wcześniej.
