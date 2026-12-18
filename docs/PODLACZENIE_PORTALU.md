# Konta na zaproszenie — instrukcja podłączenia

Stan: 10.11.2026. Kod przygotowany; Supabase, poczta i CAPTCHA jeszcze niepodłączone. Strona obecnie nie przyjmuje haseł. Nie wysłano zaproszeń.

## Jak to będzie działać

Po zdanym egzaminie administrator Centrali SKS rozpatruje zgłoszenie. Nowy instruktor otrzymuje zaproszenie na adres z egzaminu i ustawia własne hasło. Zasady obsługi i pilotażu opisano poniżej.

## 1. Projekt i baza

1. Utwórz nowy, dedykowany projekt Supabase w odpowiednim regionie UE.
2. Przed zapraszaniem użytkowników wykonaj w SQL Editor plik `backend/001_invite_only_access.sql`. To transakcyjna migracja do jednorazowego wykonania w nowym projekcie. Najpierw sprawdź ją w projekcie testowym.
3. Powstają: tabela `instructor_access`, generator stałego ID, RLS, funkcja `portal_has_access` i prywatny bucket `instructor-materials`.

Nowy użytkownik ma `enabled = false`; brak daty ważności także blokuje dostęp. Instruktor może odczytać tylko własny profil. Nie może zmieniać ID, daty ani flagi aktywacji. Pełnych materiałów PDF i danych uczestników nie umieszczaj w publicznym repozytorium.

## 2. Auth i poczta

W ustawieniach Auth projektu:

1. Wyłącz **Allow new users to sign up**. Nie włączaj kont anonimowych. Używamy zaproszenia administratora, e-maila i hasła.
2. Site URL ustaw na `https://karolhuzarski-maker.github.io/stop-krwotokom-system/konto.html`. Zaproszenia z Dashboard wrócą na stronę ustawienia hasła.
3. Ten sam dokładny adres dodaj do dozwolonych przekierowań Auth. Nie dodawaj szerokich wzorców `*` w produkcji.
4. Ustaw minimum 12 znaków hasła również w Auth. Ustaw serwerowe limity prób logowania i wysyłania wiadomości.
5. Podłącz własnego nadawcę SMTP. Dane SMTP wpisujesz w Supabase, nigdy w repozytorium. SPF/DKIM i ewentualny DMARC ustaw według instrukcji dostawcy poczty.
6. Przetestuj polskie wiadomości zaproszenia i resetu. Szablony muszą zachować poprawny link `ConfirmationURL`, a powrót prowadzić do `konto.html`.

Przy zaproszeniu przez API można podać `redirectTo` w `inviteUserByEmail`, ale takie wywołanie wymaga zaufanego serwera. W Centrali to zadanie wykonuje funkcja serwerowa `sks-instruktorzy`. Klucze administracyjne pozostają na serwerze.

## 3. Publiczna konfiguracja strony

W `assets/js/portal-config.js` uzupełnij:

```js
window.SK_PORTAL_CONFIG = Object.freeze({
  supabaseUrl: 'https://IDENTYFIKATOR-PROJEKTU.supabase.co',
  publishableKey: 'sb_publishable_TUTAJ_PUBLICZNY_KLUCZ',
  turnstileSiteKey: ''
});
```

Użyj aktualnego klucza **publishable**. Kod odrzuca klucze secret/service_role i stare JWT anon. URL projektu i publishable key są publiczne; dostęp chroni RLS i funkcja serwerowa, nie ukrycie klucza lub przycisku.

Po publikacji konfiguracji pojawi się prawdziwe logowanie i własny profil z ID oraz ważnością. Operacje na kursach i certyfikatach nadal wymagają osobnego zaplecza.

## 4. Ochrona „jestem człowiekiem”

Przygotowano Cloudflare Turnstile zgodnie z integracją CAPTCHA w Supabase Auth.

1. Utwórz widget dla hosta `karolhuzarski-maker.github.io`. Ścieżka repozytorium nie jest częścią hosta.
2. Włącz CAPTCHA w Supabase Auth, wybierz Turnstile i tam zapisz **sekretny** klucz Turnstile.
3. Do `turnstileSiteKey` wpisz wyłącznie **publiczny sitekey**.
4. Uruchom obie strony integracji razem. Sprawdź logowanie i reset hasła bez tokenu, z poprawnym i z wygasłym tokenem.

Turnstile dobiera sposób potwierdzenia; nie zawsze pokazuje checkbox. Token formularza weryfikuje usługa Auth. Przyszły formularz zapisów wymaga własnej weryfikacji serwerowej i limitów.

## 5. Autoryzacja w Centrali SKS

Po wersji 010 zastosuj raz `backend/011_instructor_desk.sql` i wdróż `supabase/functions/sks-instruktorzy`. Funkcja używa kluczy ze środowiska Supabase, sprawdza sesję w Auth i wywołuje procedurę decyzji w kontekście zalogowanej osoby. Dozwolony powrót z zaproszenia to `https://stopkrwotokom-system.pl/konto.html`. Sprawdzenie połączenia nie wysyła maila.

- W pilotażu można przetestować formularz na fikcyjnych danych. Nigdy nie przyznawaj licencji za próbę własną. Edycja istniejących danych w rejestrze zapisuje rzeczywiste zmiany również w pilotażu.
- W trybie ręcznym albo produkcyjnym z włączoną pocztą otwórz **Zdane egzaminy → Odśwież listę**. Wyszukaj e-mail, kliknij **Rozpatrz**, sprawdź tożsamość, kwalifikacje i płatność, uzupełnij imię i nazwisko i potwierdź decyzję. Odrzucenie można cofnąć. Wynik egzaminu pozostaje w historii.
- Zaproszenie do portalu nadaje Supabase Auth. Adres odbiorcy, wynik i okres licencji pochodzą z bazy. Potwierdzone konto zachowuje numer i dostaje przedłużenie bez drugiego zaproszenia. Okres liczy się od daty zatwierdzenia w Polsce lub od późniejszego dnia ważności dotychczasowej licencji. Dodatkowa nierozliczona płatność blokuje zatwierdzenie.
- W razie przerwania operacji odśwież listę. Blokada równoczesnej wysyłki trwa do 2 minut. Jeśli zaproszenie wyszło i nie udało się potwierdzić aktywacji, zweryfikuj stan konta przed wznowieniem. Każdy egzamin może nadać uprawnienia raz.
- **Rejestr instruktorów → Edytuj dane** zmienia wyłącznie imię, nazwisko i opcjonalny kontakt. Domyślny kontakt to adres logowania. Zmiana loginu wymaga oddzielnego potwierdzenia tożsamości. Poprawiona legitymacja jest dostępna po odświeżeniu profilu. Wcześniej pobrane kopie pozostają bez zmian.
- Przed uruchomieniem dla kandydatów sprawdź wysyłkę i powrót z zaproszenia na kontrolowanym koncie testowym w osobnym środowisku. Przypadki testowe bazy są w `tests/sks-instructors-postgres.sql`.

### Legitymacje i weryfikacja instruktora

Po 011 uruchom raz `backend/012_instructor_credentials.sql`. Migracja nie zmienia dat ważności, uprawnień ani ustawień poczty. Przypisuje losowe kody już wydanym legitymacjom z włączonym profilem, datą i nazwiskiem. Następne kody powstają przy aktywacji. Do czasu instalacji wersja 011 zachowuje dotychczasowe drukowanie z potwierdzeniem u organizatora.

- **Centrala SKS → Rejestr instruktorów → Pokaż QR i status** pokazuje kod i historię zmian. Wybierz decyzję, wpisz powód i potwierdź dane instruktora. Zawieszenie lub cofnięcie blokuje dostęp do funkcji instruktorskich i odnowienie przez kolejkę egzaminów. Przywrócenie nie przedłuża licencji. Nie można zablokować konta właściciela.
- **Mój profil i ID** generuje QR na obu wersjach językowych z tego samego identyfikatora. Po pierwszym wdrożeniu posiadacze starszych PDF muszą zapisać nowy egzemplarz. Po odnowieniu warto również zaktualizować datę na wydruku. Kod pozostaje ten sam.
- Każdy posiadacz kodu QR lub kopii może wyświetlić imię i nazwisko, numer, status i datę ważności. Porównaj dane z okazaną legitymacją. Strona `id.html` pokazuje godzinę sprawdzenia według czasu polskiego. Dla zablokowanego konta podaje tylko nieaktywność, bez powodu i historii. Kod nie służy do logowania.
- Po wersji 012 zastosuj raz `backend/016_instructor_number_check.sql` w transakcji. W portalu wybierz **Sprawdź instruktora** lub otwórz [formularz publiczny](https://stopkrwotokom-system.pl/#panel/verify). Wpisz pełny numer SKS-I albo rok i trzy cyfry. Formularz działa również bez logowania.
- Rejestr sprawdza dokładny numer, wystawioną legitymację, dane posiadacza, aktywację, brak blokady i ważność do końca dnia w Polsce. Zwraca tylko wynik i czas sprawdzenia. Numer nieznany, wygasły, zawieszony i cofnięty dają ten sam brak potwierdzenia. Imię i nazwisko porównaj po zeskanowaniu QR.
- Funkcja `sks_verify_instructor_number` dopuszcza do 20 sprawdzeń w minucie na klienta. Licznik jest prywatny. Przy kolejnych zapytaniach usuwane są okna starsze niż poprzednia minuta. Schemat `sks_lookup` pozostaje poza schematami Data API.
- Weryfikacja wdrożenia bez użycia danych osobowych polega na sprawdzeniu, czy 32 zera zwracają status `unknown`, a ekran pokazuje nierozpoznany kod. Scenariusze z uprawnieniami uruchamiaj na danych fikcyjnych w odizolowanej bazie zgodnie z `tests/sks-credentials-postgres.sql`.

### Kwalifikacje zawodowe

Na nowej bazie po wersji 012 zastosuj po kolei `backend/014_instructor_qualifications.sql` oraz `backend/015_admin_qualifications.sql`. Nie uruchamiaj ponownie już zastosowanych migracji.

- **Mój profil i ID → Kwalifikacje zawodowe** pozwala aktywnemu instruktorowi zapisać jeden opcjonalny wpis. Opcja „Inne” przyjmuje własną nazwę do 100 znaków. „Nie podano” i „Usuń wpis” usuwają zapis.
- **Centrala SKS → Rejestr instruktorów → Podgląd** pozwala administratorowi poprawić wpis wybranej osoby. Przed zapisem widać aktualne dane i podgląd zmiany. Jeśli ktoś zmieni wpis w tym samym czasie, wczytaj aktualne dane i ponów edycję.
- Filtr pokazuje liczbę osób według kwalifikacji. Wyszukiwarka obejmuje też własne opisy specjalizacji. Zaznacz „Porównaj” przy kilku osobach, aby zestawić kwalifikacje, status i ważność licencji. Wybór pozostaje przy zmianie filtra.
- Wpis ma charakter informacyjny. Nie nadaje uprawnień, nie zmienia dokumentów i nie pojawia się w publicznej weryfikacji QR.

### Ręczne zarządzanie awaryjne

1. Dashboard → Authentication → Users → Add user → Invite user. Podaj e-mail. Instruktor sam ustawi hasło po otrzymaniu linku.
2. W Table Editor → `instructor_access` znajdź wiersz z UUID zaproszonego użytkownika. E-mail jest widoczny w Authentication → Users.
3. Uzupełnij `display_name`, ustaw `enabled = true` i `valid_until` zgodnie z zatwierdzoną umową/regulaminem. ID jest generowane automatycznie i pozostaje stałe przy odnowieniu.
4. Dostęp odbierasz przez `enabled = false`; odnawiasz przez datę `valid_until`. Wskazany dzień jest ważny do końca dnia w Warszawie.

Materiały są autoryzowane przy żądaniu do prywatnego magazynu. Jeśli później użyjemy podpisanych linków, ich ważność musi być krótka: wydany link działa do wygaśnięcia, pobranego pliku nie można zdalnie odebrać.

## 6. Próba przed udostępnieniem

- Dwa zaproszone konta widzą wyłącznie własne profile; nieznany adres nie może się sam zarejestrować.
- Brak sesji nie daje odczytu profili ani prywatnych plików. Próby zmiany `enabled`, ID i daty przez API użytkownika są odrzucane.
- Konto wyłączone lub z wczorajszą datą nie pobiera materiału; konto z dzisiejszą datą działa do końca dnia w Warszawie.
- Cofnięcie uprawnień jest skuteczne także w już otwartej sesji przy nowym żądaniu do bazy/magazynu.
- Zaproszenie, wygasły link, ustawienie hasła, wylogowanie, reset i Turnstile działają na komputerze i telefonie.
- Poczta rzeczywiście dociera z własnego nadawcy. Przed zbieraniem danych opublikuj właściwą informację o prywatności i ustal zasady obsługi danych.

Nie wykonano tych testów integracyjnych bez projektu Supabase i poczty. Testy repozytorium imitują odpowiedzi Auth; SQL/RLS wymaga sprawdzenia w rzeczywistej bazie.

## Kolejny etap

Przygotowane są **konta, własny profil i ważność uprawnień**. Do pełnego portalu potrzebne są tabele kursów/uczestników z RLS, zapis ćwiczeń, serwerowe certyfikaty i QR, rejestr weryfikacji oraz ślad zmian. Biblioteka ma przygotowany prywatny magazyn; interfejs pobierania plików pozostaje do podłączenia. Zapisy i płatności nie działają.

Przy własnej domenie zaktualizuj razem: publikację/DNS, Site URL i redirect Auth, host Turnstile, canonical/OG oraz sitemap. Obecna zmiana nie zmienia DNS.

## Dokumentacja

- Supabase: [konfiguracja Auth](https://supabase.com/docs/guides/auth/general-configuration), [zaproszenia](https://supabase.com/docs/reference/javascript/auth-admin-inviteuserbyemail), [SMTP](https://supabase.com/docs/guides/auth/auth-smtp), [CAPTCHA](https://supabase.com/docs/guides/auth/auth-captcha), [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).
- Cloudflare: [Turnstile](https://developers.cloudflare.com/turnstile/).
