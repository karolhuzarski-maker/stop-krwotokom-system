# Materiały instruktorskie SKS

## Wydanie 1.0 z 19.12.2026 r. z korektą z 27.12.2026 r.

Na [stronie głównej](https://stopkrwotokom-system.pl/) są dwa publiczne dokumenty. Pliki SK-01 i SK-02 z końcówką `_1.0.1.pdf` zawierają korektę opisu ucisku przez odzież. Wcześniejsze adresy z końcówkami `_0.9.pdf` i `_1.0.pdf` otwierają tę samą treść. Przy aktualizacji podmień również kopie pod tymi adresami.

| Dokument | Edytowalna treść | PDF |
|---|---|---|
| SK-01 | [Preambuła](<SK-01 Preambula PL.md>) | [2 strony](../assets/docs/SK-01_Preambula_SKS_1.0.1.pdf) |
| SK-02 | [Karta programu](<SK-02 Karta programu PL.md>) | [6 stron](../assets/docs/SK-02_Karta_programu_SKS_1.0.1.pdf) |

W [portalu instruktora](https://stopkrwotokom-system.pl/#panel/materials) są oba powyższe PDF-y, standard SK-03, prezentacja SKS-P01 oraz scalony komplet. Standard, prezentacja i komplet są przeznaczone wyłącznie dla autoryzowanych instruktorów i Centrali. Nie umieszczaj ich w publicznym repozytorium ani w serwisie GitHub Pages.

## Aktualizacja prywatnych dokumentów

1. W panelu Centrali wejdź w **Materiały** i wybierz **Publikacja materiałów**. Prześlij PDF-y z zatwierdzonego wydania. Ponowne przesłanie tej samej nazwy zastępuje plik.
2. Przy zmianie nazwy zaktualizuj katalog `skMaterialCatalogue` w `assets/js/app.js` i oznaczenie wersji skryptu w `index.html`. Upewnij się, że każdemu wpisowi odpowiada właściwy PDF w katalogu głównym prywatnego magazynu `instructor-materials`.
3. Otwórz i pobierz dokumenty. Sprawdź zgodność z oryginałami, a także brak publicznego dostępu do plików prywatnych. Przenieś stare pliki z katalogu głównego do archiwum w prywatnym magazynie. Do operacji na plikach używaj Supabase Storage.
4. Odśwież portal. Wersje archiwalne i pliki robocze nie powinny pojawiać się na liście.

Dostęp do odczytu kontrolują zasady RLS. Link do pobrania jest ważny 60 sekund. Wgranie plików do GitHub Pages nie aktualizuje magazynu portalu. Przy nowej instalacji uwzględnij migracje w `backend/`, w tym `004_private_materials_admin.sql` i `013_materials_multiformat.sql`.

## Pozostałe źródła

Polskie źródła standardu SK-03 sprzed wydania 1.0 pozostają w prywatnym repozytorium `karolhuzarski-maker/polish-bleed-control-system`. Wcześniejszy skrypt `tools/publish_material.py` obsługuje jedynie trzy określone nazwy plików 0.9 i limit 10 MiB. Nie obsługuje kompletnego wydania 1.0.

Angielskie SK-01 i SK-02 są utrzymywane w `karolhuzarski-maker/pbcs-preview/docs/`. Angielski SK-03 jest obok polskiego standardu w prywatnym repozytorium. Dokładne mapowanie i sposób budowy PDF-a EN opisano w jego `instructor-materials/README.md`.
