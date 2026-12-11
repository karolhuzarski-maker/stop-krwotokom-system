# Materiały instruktorskie SKS — źródła i stałe adresy

Aktualizacja: 11.12.2026. Do SK-01, SK-02 i SK-03 dodano wyłącznie informacje o planowanym module K9 kursu instruktorskiego. Zachowano dotychczasową treść, układ i liczbę stron polskich PDF-ów.

## Zakres
Biblioteka w zakładce **Materiały** portalu SKS jest oparta na prywatnym bucketcie Supabase Storage `instructor-materials`. Standard szkoleniowy SK-03 jest dostępny tylko po uwierzytelnieniu i spełnieniu warunków RLS.

Na stronie publicznej, przy opisie systemu, dostępne są:
- `assets/docs/SK-01_Preambula_SKS_0.9.pdf` — Preambuła;
- `assets/docs/SK-02_Karta_programu_SKS_0.9.pdf` — Karta programu.

W prywatnej bibliotece instruktora pozostaje `SK-03_Standard_szkoleniowy_SKS_0.9.pdf` — Standard szkoleniowy.

**Uwaga:** 0.9 oznacza redakcyjną wersję roboczą, a 1.0 w podtytule oznacza wersję programu. Zawartość **nie została jeszcze poddana pełnemu audytowi klinicznemu i prawnemu**.

## Jednorazowa aktywacja bezpiecznego uploadu
1. Jako właściciel projektu Supabase otwórz **SQL Editor → New query**.
2. Skopiuj i wykonaj `backend/004_private_materials_admin.sql` (w repozytorium).
3. Załóż, że `backend/001_invite_only_access.sql` i `backend/003_centrala_sks.sql` są już wykonane.

Ta migracja pozostawia bucket prywatnym, dopuszcza odczyt dla aktywnych instruktorów i administratora oraz dopuszcza przesyłanie pliku PDF tylko dla jedynego administratora Centrali SKS.

## Publikacja PDF-ów w portalu
1. Pobierz `SK-03_Standard_szkoleniowy_SKS_0.9.pdf` i zapisz go lokalnie.
2. Zaloguj się jako administrator i otwórz: `https://stopkrwotokom-system.pl/#panel/materials`.
3. W dolnej części sekcji **Publikacja dokumentów — Centrala SKS** wybierz plik SK-03.
4. Kliknij **Opublikuj pliki PDF**.
5. Po ponownym załadowaniu biblioteki karta Standardu szkoleniowego pokaże **Dostępny PDF**. Prawa dostępu są egzekwowane w Supabase przez RLS.

**Nie** przesyłaj SK-03, ZIP-a ani źródłowych plików Markdown do publicznego folderu `assets/`, bo obejdzie to kontrolę dostępu. Nazwa pliku i rozszerzenie `.pdf` muszą pozostać niezmienione przy tym pierwszym wdrożeniu.

## Aktualizacje

Adresy dokumentów są stałe. Przy poprawkach zachowaj istniejące nazwy plików, także końcówkę `_0.9.pdf`; aktualną datę i stan dokumentu podawaj wewnątrz PDF-a. Historię zmian przechowuje GitHub. Nie trzeba zmieniać kart dokumentów ani ich linków w `index.html`.

| Dokument | Edytowalna treść | Publikowany PDF |
| --- | --- | --- |
| SK-01 PL | `docs/SK-01 Preambula PL.md` | `assets/docs/SK-01_Preambula_SKS_0.9.pdf` w tym repozytorium |
| SK-02 PL | `docs/SK-02 Karta programu PL.md` | `assets/docs/SK-02_Karta_programu_SKS_0.9.pdf` w tym repozytorium |
| SK-03 PL | `instructor-materials/SK-03 Standard szkoleniowy PL.md` w prywatnym repozytorium `karolhuzarski-maker/polish-bleed-control-system` | `instructor-materials/SK-03_Standard_szkoleniowy_SKS_0.9.pdf` w tym samym prywatnym repozytorium; kopia do odczytu w prywatnym Supabase Storage |

Przy edycji utrzymuj zgodność Markdown i PDF. Polskie Markdowny są edytowalnym zapisem pełnej treści; sama zmiana Markdown nie przebudowuje PDF-a. Publiczne PDF-y aktualizuje się pod powyższymi ścieżkami w GitHubie. GitHub Pages publikuje je pod dotychczasowymi adresami bez edytowania strony.

SK-03 PL po zapisaniu w prywatnym GitHubie wymaga zastąpienia pliku pod tą samą nazwą w prywatnym bucketcie `instructor-materials` projektu `STOP-KRWOTOKOM-PORTAL`. Preferowana publikacja odbywa się bezpośrednio przez `tools/publish_material.py` w prywatnym repozytorium. Skrypt przesyła gotowy PDF z katalogu roboczego agenta, bez pobierania na komputer użytkownika i bez okna wyboru pliku. Korzysta z istniejącego dostępu administratora, sprawdza aktualny plik przed podmianą i porównuje wynik bajt po bajcie. Instrukcja jest w prywatnym `instructor-materials/README.md`. Alternatywnie można użyć panelu Centrali opisanego wyżej lub **Supabase → Storage → instructor-materials → Replace file**.

Nie ma automatycznej synchronizacji między GitHubem i Supabase. Publikacja jest częścią aktualizacji wykonywanej przez osobę lub agenta; użytkownik nie musi ponownie dostarczać źródła ani przepinać linków. Jeśli w bucketcie nadal są kopie SK-01 i SK-02, zastąp je również aktualnymi PDF-ami. 11.12.2026 bezpośrednio opublikowano i zweryfikowano wszystkie trzy uzupełnione polskie PDF-y.

SK-03 pozostaje materiałem prywatnym. Nie przenoś jego PDF-a ani Markdown do publicznego repozytorium. Angielskie SK-01 i SK-02 są utrzymywane w `karolhuzarski-maker/pbcs-preview/docs/`; angielski SK-03 jest obok polskiego standardu w prywatnym repozytorium. Dokładne mapowanie i sposób budowy PDF-a EN opisano w jego `instructor-materials/README.md`.
