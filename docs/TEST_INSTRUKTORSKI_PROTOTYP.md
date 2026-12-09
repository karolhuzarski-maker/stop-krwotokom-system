# Test wiedzy instruktorskiej - wersja robocza

Strona: `test-instruktora/index.html`. Nie ma odnośnika do niej na stronie głównej. Zmiany są przygotowane na osobnej gałęzi, bez publikacji na działającej domenie i bez połączenia z Supabase.

## Zakres

- 30 autorskich pytań jednokrotnego wyboru, po cztery odpowiedzi; kolejność odpowiedzi jest losowana osobno dla każdej próby. Każde pytanie ma zapisane źródło i redakcyjne uzasadnienie odpowiedzi. Zdjęcia z poprzedniej wersji usunięto z pytań, ponieważ nie przedstawiały jednoznacznie opisanego błędu.
- 45 minut od naciśnięcia „Rozpocznij test”, także po zamknięciu karty. Po upływie czasu odpowiedzi są automatycznie podliczane po powrocie na stronę.
- Próg 70%, czyli minimum 21 prawidłowych odpowiedzi z 30. Brak odpowiedzi daje zero punktów.
- Powrót do pytań, mapa postępu, podsumowanie przed zakończeniem, wynik oraz nowa próba robocza.
- Zapis postępu i wyniku w `localStorage` przeglądarki. Bez wysyłania danych kandydatów i wyników na serwer.

Pytania z pliku `assets/js/exam/questions.mjs` przygotowano na podstawie roboczej Karty programu SK-02 i Standardu SK-03 w wersji 0.9, późniejszej roboczej wersji angielskiej SK-03 oraz ustaleń programowych. To wersja 2 banku, przygotowana do przeglądu merytorycznego. Pytania dotyczące miejsca założenia opaski, grubej odzieży, niepoluzowywania jej po założeniu, przekazania czasu i kontroli dwóch ran kończyny wymagają doprecyzowania w polskim SK-03 przed zatwierdzeniem. Każde pytanie trzeba jeszcze sprawdzić klinicznie i redakcyjnie; nie traktować tej wersji jako oficjalnego egzaminu kwalifikacyjnego.

Zmiana banku unieważnia stary lokalny zapis próby (wersja sesji i klucz pamięci przeglądarki zostały podniesione do v2), aby wcześniejsze odpowiedzi nie były oceniane według nowego klucza.

## Istotne ograniczenie

Repozytorium i strona GitHub Pages są publiczne. W obecnym prototypie klucz odpowiedzi znajduje się w pobieranym pliku JavaScript, a zegar i dane są po stronie użytkownika. Osoba techniczna może je podejrzeć lub zmienić. Wynik nie może samodzielnie uruchamiać uprawnień, certyfikatu ani rozliczenia.

Przed udostępnieniem kandydatom trzeba przenieść bazę pytań, ocenianie, zegar rozpoczęcia, limity podejść i zapis wyników do zaufanego zaplecza (planowany istniejący projekt Supabase). Wtedy dostęp dostanie wyłącznie zaproszony kandydat, a administrator będzie zatwierdzał autoryzację po weryfikacji wyników. Prototyp nie ingeruje w obecną bazę, logowanie ani panel.

## Lokalne uruchomienie i sprawdzenie

Z katalogu repozytorium uruchom `python3 -m http.server 8000`, a następnie otwórz `http://localhost:8000/test-instruktora/`. Moduły JavaScript wymagają serwera HTTP, więc bezpośrednie otwarcie pliku HTML przez `file://` nie wystarczy.

Uruchom `npm test` i `npm run check`. Sprawdź również ręcznie na telefonie i komputerze: odpowiedź, cofnięcie, odświeżenie, podsumowanie, zakończenie przed czasem oraz zachowanie po upływie 45 minut. Osobny test na żywym Supabase będzie potrzebny dopiero przy integracji.
