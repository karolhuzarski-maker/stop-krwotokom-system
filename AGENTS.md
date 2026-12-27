# Publikacja strony i portalu SKS

- Zmiana regulaminu, polityki prywatności lub kodu nie oznacza zgody na pokazanie komunikatu o zmianach. Historię zmian zapisuj w dokumentach lub w opisie zmiany w GitHubie. Nie dodawaj pasków z wersją, datą ani opisem zmian na stronie głównej, pulpicie instruktora ani w Centrali SKS.
- Zachowaj dostęp do dokumentów w menu oraz stopce. Zachowaj ostrzeżenia dotyczące sesji, błędy formularzy i komunikaty wymagające działania użytkownika.
- Przygotuj poprawkę na gałęzi roboczej z aktualnego `main`. Poczekaj na wynik kontroli `SKS - kontrola komunikatow` dla dokładnie tej wersji oraz pozostałych testów dotyczących zmiany. Po udanych testach scal sprawdzoną poprawkę do `main` w zakresie zleconej publikacji. Nie wyłączaj kontroli w celu opublikowania poprawki.
- Kontrolę można też uruchomić lokalnie poleceniem `python tests/portal_notices.py` z zainstalowanym pakietem Playwright i Chromium. Zmienna `SKS_CHROME` pozwala wskazać plik wykonywalny Chrome. Test korzysta z danych fikcyjnych.
