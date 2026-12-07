/*
 * Wersja robocza pytań do przeglądu merytorycznego przez właściciela programu.
 * Ten plik jest PUBLICZNY w repozytorium i zawiera klucz odpowiedzi. Nie wolno
 * używać go do produkcyjnej certyfikacji bez serwerowej bazy pytań i oceniania.
 * Każde pytanie ma jedną najlepszą odpowiedź, indeksowaną od zera.
 */
export const QUESTION_BANK = Object.freeze([
  {
    id: 'sk-001', category: 'Rozpoznanie i bezpieczeństwo', source: 'SK-03 §4',
    prompt: 'Po urazie kończyny spodnie szybko nasiąkają krwią. Poszkodowany odpowiada na pytania, ale krew nadal wypływa. Jaką ocenę i pierwsze działanie powinien wskazać kursant?',
    options: [
      'Najpierw całkowicie odsłonić kończynę, a dopiero potem ocenić, czy zacząć ucisk.',
      'Uznać krwawienie za potencjalnie zagrażające życiu i od razu rozpocząć jego kontrolę.',
      'Najpierw określić rodzaj uszkodzonego naczynia, potem dobrać sposób tamowania.',
      'Odłożyć ucisk do przyjazdu ZRM, ponieważ poszkodowany pozostaje przytomny.'
    ], correctIndex: 1
  },
  {
    id: 'sk-002', category: 'Rozpoznanie i bezpieczeństwo', source: 'SK-03 §4',
    prompt: 'Kursant chce przed działaniem odróżnić krwawienie żylne od tętniczego na podstawie koloru krwi. Krew intensywnie wypływa i gromadzi się na podłożu. Jak powinien poprowadzić go instruktor?',
    options: [
      'Pozwolić mu najpierw sprawdzić kolor przy lepszym oświetleniu, bo od tego zależy rozpoczęcie ucisku.',
      'Skierować uwagę na skalę i dynamikę krwawienia oraz rozpoczęcie jego kontroli.',
      'Najpierw zebrać wywiad i oznaczyć klasę wstrząsu, potem zająć się raną.',
      'Polecić czekać na pomiar ciśnienia, bo obraz krwawienia nie pozwala ocenić zagrożenia.'
    ], correctIndex: 1
  },
  {
    id: 'sk-003', category: 'Rozpoznanie i bezpieczeństwo', source: 'SK-03 §14',
    prompt: 'Przy poszkodowanym widać intensywne krwawienie, ale dojście prowadzi przez miejsce z aktywnym zagrożeniem. Co należy zrobić przed podejściem?',
    options: [
      'Podejść natychmiast, bo przy krwotoku bezpieczeństwo ratownika ma mniejsze znaczenie.',
      'Najpierw ocenić możliwość bezpiecznego podejścia i nie tworzyć kolejnego poszkodowanego.',
      'Poczekać bez żadnego działania do przyjazdu zespołu ratownictwa.',
      'Wejść tylko wtedy, gdy są dostępne rękawiczki.'
    ], correctIndex: 1
  },
  {
    id: 'sk-004', category: 'Rozpoznanie i bezpieczeństwo', source: 'SK-03 §14',
    prompt: 'Świadkowie mogą podzielić się zadaniami przy osobie z ciężkim krwotokiem. Która organizacja działania odpowiada standardowi?',
    options: [
      'Wszyscy najpierw czekają, aż jedna osoba zakończy rozmowę telefoniczną.',
      'Jedna osoba uruchamia pomoc medyczną, a druga równolegle kontroluje krwawienie.',
      'Pomoc można wezwać dopiero po całkowitym zakończeniu opatrunku.',
      'Zgłoszenie jest niepotrzebne, jeżeli ktoś rozpoczął ucisk.'
    ], correctIndex: 1
  },
  {
    id: 'sk-005', category: 'Rozpoznanie i bezpieczeństwo', source: 'SK-03 §14',
    prompt: 'Jakiego numeru jako pierwszego wyboru dla nagłego zdarzenia medycznego uczą materiały STOP KRWOTOKOM SYSTEM?',
    options: ['998, a 999 jest błędny.', '999; numer 112 także jest prawidłową alternatywą.', '112; numer 999 nie jest już używany.', 'Wyłącznie numeru lokalnej izby przyjęć.'],
    correctIndex: 1
  },
  {
    id: 'sk-006', category: 'Rozpoznanie i bezpieczeństwo', source: 'SK-03 §15',
    prompt: 'Na miejscu nie ma rękawiczek, ale dostępna jest nieprzepuszczalna torba foliowa. Który przekaz dla kursanta jest zgodny ze standardem?',
    options: [
      'Każda pomoc wymaga obowiązkowego kontaktu gołą dłonią z krwią.',
      'Można rozważyć torbę jako barierę, oceniając bezpieczeństwo i możliwość skutecznego ucisku.',
      'Nie wolno użyć żadnej bariery poza certyfikowanymi rękawiczkami.',
      'Bariera zastępuje potrzebę ucisku na miejsce krwawienia.'
    ], correctIndex: 1
  },
  {
    id: 'sk-007', category: 'Ucisk bezpośredni', source: 'SK-03 §2.3, §5',
    prompt: 'Krew intensywnie przesiąka przez spodnie. Miejsce urazu nie jest jeszcze odsłonięte. Jaka jest właściwa pierwsza czynność?',
    options: [
      'Najpierw odsłonić całe miejsce urazu, nawet jeśli opóźni to rozpoczęcie ucisku.',
      'Rozpocząć mocny ucisk przez odzież, a następnie uzyskać dostęp do rany.',
      'Założyć opatrunek na odzież i uznać działanie za zakończone bez oceny źródła.',
      'Poczekać na nożyczki, ponieważ ucisk przez odzież jest zabroniony.'
    ], correctIndex: 1
  },
  {
    id: 'sk-008', category: 'Ucisk bezpośredni', source: 'SK-03 §5',
    prompt: 'Uczestnik uciska kilka centymetrów obok rany, a krew nadal wypływa. Jaką korektę powinien wprowadzić instruktor?',
    options: [
      'Zwiększyć nacisk w tym samym, przypadkowym miejscu.',
      'Zlokalizować źródło i przenieść mocny, ciągły ucisk bezpośrednio nad miejsce krwawienia.',
      'Całkowicie zrezygnować z ucisku bezpośredniego.',
      'Co kilka sekund zdejmować materiał, żeby sprawdzać kolor krwi.'
    ], correctIndex: 1
  },
  {
    id: 'sk-009', category: 'Ucisk bezpośredni', source: 'SK-03 §5',
    prompt: 'Kursant co kilka sekund odrywa rękę od krwawiącej rany, żeby zobaczyć, czy ucisk działa. Co należy poprawić?',
    options: [
      'Niepotrzebne przerywanie ucisku; nacisk powinien być mocny i ciągły.',
      'Używanie dłoni, ponieważ uciskać wolno wyłącznie opatrunkiem.',
      'Brak wcześniejszego określenia grupy krwi.',
      'Ułożenie ręki; ucisk trzeba przenieść daleko od rany.'
    ], correctIndex: 0
  },
  {
    id: 'sk-010', category: 'Ucisk bezpośredni', source: 'SK-03 §6, §7',
    prompt: 'Nie ma apteczki ani fabrycznej opaski uciskowej. Którą czynność powinien ćwiczyć uczestnik zgodnie z programem?',
    options: [
      'Skręcanie paska od spodni w improwizowaną opaskę.',
      'Mocny, nieprzerwany ucisk na miejsce krwawienia z użyciem dostępnego materiału.',
      'Samo uniesienie kończyny bez kontaktu z raną.',
      'Wstrzymanie działania do chwili dostarczenia specjalistycznego sprzętu.'
    ], correctIndex: 1
  },
  {
    id: 'sk-011', category: 'Ucisk bezpośredni', source: 'SK-03 §2.3',
    prompt: 'Po rozpoczęciu ucisku przez odzież warunki pozwalają już na odsłonięcie rany. Jaka jest kolejna logiczna sekwencja?',
    options: [
      'Przerwać pomoc, poczekać na ZRM, potem odsłonić.',
      'Odsłonić, zlokalizować źródło i dobrać technikę, pilnując kontroli krwawienia.',
      'Zająć się tylko zapisem czasu zdarzenia.',
      'Założyć opaskę na każdą ranę bez względu na lokalizację.'
    ], correctIndex: 1
  },
  {
    id: 'sk-012', category: 'Ucisk bezpośredni', source: 'SK-03 §2.2, §12',
    prompt: 'Instruktor pokazuje prawidłowy chwyt ucisku, ale po pokazie krew nadal wypływa z trenażera. Jaki wniosek jest najważniejszy dydaktycznie?',
    options: [
      'Technika została pokazana, więc cel został osiągnięty.',
      'Celem jest zatrzymanie krwawienia; trzeba skorygować działanie i ponownie ocenić efekt.',
      'Ocena efektu ma sens dopiero po zakończeniu całego kursu.',
      'Wystarczy zmienić slajd, aby nie zatrzymywać tempa zajęć.'
    ], correctIndex: 1
  },
  {
    id: 'sk-013', category: 'Opatrunek i pakowanie', source: 'SK-03 §8',
    prompt: 'Opatrunek wygląda schludnie, ale nie wywiera nacisku na miejsce urazu. Jak należy ocenić jego działanie?',
    options: [
      'Jest prawidłowy, jeśli zakrywa całą ranę.',
      'Nie spełnia celu; opatrunek uciskowy ma utrzymywać odpowiedni nacisk i wymaga kontroli skuteczności.',
      'Można uznać go za skuteczny bez sprawdzania krwawienia.',
      'Nacisk jest zbędny, jeśli materiał jest sterylny.'
    ], correctIndex: 1
  },
  {
    id: 'sk-014', category: 'Opatrunek i pakowanie', source: 'SK-03 §8, §12',
    prompt: 'Po założeniu opatrunku krew nadal wyraźnie wypływa. Co powinien zrobić uczestnik?',
    options: [
      'Uznać opatrunek za zakończony, bo został prawidłowo zamocowany.',
      'Zastosować odpowiednie działanie korygujące i ponownie sprawdzić, czy krwawienie ustało.',
      'Odczekać bez dalszej oceny do przyjazdu ZRM.',
      'Zacząć szukać rozpoznania rodzaju naczynia zamiast działać.'
    ], correctIndex: 1
  },
  {
    id: 'sk-015', category: 'Opatrunek i pakowanie', source: 'SK-03 §9; zakres ran do pakowania: decyzja programowa',
    prompt: 'W którym z poniższych przypadków instruktor powinien rozważyć nauczaną technikę pakowania rany?',
    options: [
      'Głęboka, silnie krwawiąca rana pachwiny odpowiednia do wypełnienia.',
      'Powierzchowne otarcie skóry głowy.',
      'Każda rana klatki piersiowej niezależnie od charakteru.',
      'Każde krwawienie z nosa.'
    ], correctIndex: 0
  },
  {
    id: 'sk-016', category: 'Opatrunek i pakowanie', source: 'SK-03 §9',
    prompt: 'Podczas pakowania rany kursant układa gazę wyłącznie na powierzchni, nie docierając do miejsca krwawienia. Jaka korekta jest właściwa?',
    image: { src: '../assets/images/sks-pakowanie-rany-ostre.webp', alt: 'Ćwiczenie pakowania rany na fantomie' },
    options: [
      'Docisnąć gazę jedynie na powierzchni i zakończyć pakowanie bez oceny źródła.',
      'Zlokalizować źródło, wypełnić przestrzeń rany materiałem i zastosować odpowiedni ucisk.',
      'Usunąć cały materiał i zakończyć ćwiczenie bez powtórzenia.',
      'Zastąpić ucisk oceną koloru krwi.'
    ], correctIndex: 1
  },
  {
    id: 'sk-017', category: 'Opatrunek i pakowanie', source: 'SK-03 §10',
    prompt: 'Kursant twierdzi, że gaza hemostatyczna sama zatrzyma krwawienie, nawet gdy jest położona obok źródła. Która odpowiedź instruktora jest zgodna ze standardem?',
    options: [
      'Tak, właściwe położenie i ucisk nie mają znaczenia.',
      'Nie; materiał należy umieścić we właściwym miejscu, ucisnąć i sprawdzić efekt.',
      'Tak, jeśli producent użył słowa „hemostatyczna”.',
      'Nie, ponieważ program zabrania wszelkich opatrunków hemostatycznych.'
    ], correctIndex: 1
  },
  {
    id: 'sk-018', category: 'Opatrunek i pakowanie', source: 'SK-03 §9, §10',
    prompt: 'Rana została wypełniona materiałem. Co w standardzie następuje po samym umieszczeniu gazy?',
    options: [
      'Przykrywa się ranę opatrunkiem, ale nie uciska, by nie poruszyć umieszczonej gazy.',
      'Stosuje się odpowiedni ucisk, utrzymuje go i ocenia, czy krwawienie zostało zatrzymane.',
      'Natychmiast usuwa się gazę, by obejrzeć dno rany.',
      'Wystarcza zapisanie marki użytego opatrunku.'
    ], correctIndex: 1
  },
  {
    id: 'sk-019', category: 'Opaska uciskowa', source: 'SK-03 §11',
    prompt: 'Którego zastosowania fabrycznej opaski uciskowej uczy kurs podstawowy?',
    options: [
      'Kontroli krwotoku z kończyny, gdy sytuacja tego wymaga.',
      'Tamowania wszystkich krwotoków z głowy.',
      'Zakładania opaski na szyję przy każdej ranie penetrującej.',
      'Zastępowania ucisku przy każdym drobnym skaleczeniu.'
    ], correctIndex: 0
  },
  {
    id: 'sk-020', category: 'Opaska uciskowa', source: 'SK-03 §11; SK-02 §8',
    prompt: 'Na kończynie występuje masywny krwotok, a fabryczna opaska jest pod ręką. Jakie kryterium prowadzi dalsze działanie?',
    image: { src: '../assets/images/trening-opaska.webp', alt: 'Ćwiczenie założenia opaski uciskowej na trenażerze kończyny' },
    options: [
      'Najpierw długo próbować innych technik i sięgnąć po opaskę dopiero po ich wyczerpaniu.',
      'Zastosować ją bez zbędnej zwłoki i dokręcić do zatrzymania krwawienia.',
      'Założyć ją luźniej, gdy pojawi się ból, i ocenić skuteczność dopiero po kilku minutach.',
      'Założyć na tułów, żeby zmniejszyć dopływ krwi do kończyny.'
    ], correctIndex: 1
  },
  {
    id: 'sk-021', category: 'Opaska uciskowa', source: 'SK-03 §11',
    prompt: 'Po założeniu fabrycznej opaski krwawienie z kończyny nadal trwa. Jaka jest prawidłowa ocena sytuacji?',
    options: [
      'Opaska działa, jeżeli jest zapięta i poszkodowany odczuwa ucisk, nawet gdy rana nadal krwawi.',
      'Opaska jest nieskuteczna; trzeba ją skorygować, a jeśli potrzeba zastosować kolejną odpowiednią opaskę.',
      'Należy ją poluzować, poczekać na ponowną ocenę i w tym czasie nie uciskać rany.',
      'Wystarczy zakryć ranę, nie sprawdzając wyniku.'
    ], correctIndex: 1
  },
  {
    id: 'sk-022', category: 'Opaska uciskowa', source: 'SK-03 §11',
    prompt: 'Co jest podstawowym kryterium skuteczności opaski uciskowej w standardzie?',
    options: [
      'Samo zapięcie opaski.',
      'Ustanie krwawienia.',
      'Kolor opakowania producenta.',
      'Brak bólu podczas zakładania.'
    ], correctIndex: 1
  },
  {
    id: 'sk-023', category: 'Opaska uciskowa', source: 'SK-03 §7, §11',
    prompt: 'Kursant proponuje ćwiczenie wykonywania opaski ze sznurka jako element kursu podstawowego. Jak powinien postąpić instruktor?',
    options: [
      'Włączyć ćwiczenie, bo każdy przypadkowy materiał jest równoważny fabrycznej opasce.',
      'Nie włączać go; program uczy fabrycznej opaski, a przy jej braku mocnego ucisku bezpośredniego.',
      'Zastąpić nim wszystkie ćwiczenia ucisku bezpośredniego.',
      'Dopuścić ćwiczenie tylko wtedy, gdy sznurek jest sterylny.'
    ], correctIndex: 1
  },
  {
    id: 'sk-024', category: 'Opaska uciskowa', source: 'SK-03 §11, §12',
    prompt: 'W jakiej kolejności kursant powinien wykonać i zakończyć aplikację fabrycznej opaski na kończynie?',
    options: [
      'Umieścić opaskę, zabezpieczyć ją luźno i założyć, że krwawienie ustało.',
      'Prawidłowo umieścić, napiąć, dokręcić do zatrzymania krwawienia, zabezpieczyć i sprawdzić efekt.',
      'Najpierw ocenić efekt, potem umieścić opaskę i pominąć jej zabezpieczenie.',
      'Dokręcić mechanizm tylko do pierwszego oporu i uznać zapięcie za potwierdzenie skuteczności.'
    ], correctIndex: 1
  },
  {
    id: 'sk-025', category: 'Kontrola i instruktaż', source: 'SK-03 §13',
    prompt: 'Krwawienie opanowano, ale podczas przenoszenia poszkodowanego ponownie pojawia się krew. Jakiej reakcji uczy standard?',
    options: [
      'Uznać poprzednią interwencję za wystarczającą i nie wracać do rany.',
      'Natychmiast ponownie ocenić miejsce urazu i skorygować kontrolę krwawienia.',
      'Poczekać na koniec transportu przed jakąkolwiek oceną.',
      'Zdjąć wszystkie zastosowane środki bez zastępczego ucisku.'
    ], correctIndex: 1
  },
  {
    id: 'sk-026', category: 'Kontrola i instruktaż', source: 'SK-03 §16',
    prompt: 'Po opanowaniu bezpośredniego krwawienia poszkodowany leży na zimnym, mokrym podłożu. Co należy uwzględnić w dalszej opiece?',
    options: [
      'Pozostawić go odsłoniętego, by stale obserwować całe ciało.',
      'W miarę możliwości odizolować od podłoża, okryć i chronić przed wiatrem oraz wilgocią.',
      'Wychłodzenie nie jest częścią programu kontroli krwotoków.',
      'Przenieść uwagę tylko na dokumentowanie użytych materiałów.'
    ], correctIndex: 1
  },
  {
    id: 'sk-027', category: 'Kontrola i instruktaż', source: 'SK-02 §7; SK-03 §17',
    prompt: 'Instruktor pokazał pakowanie rany, a grupa tylko obejrzała film. Jaki następny etap jest konieczny, żeby zrealizować praktyczny standard?',
    options: [
      'Poprosić wybraną osobę o wykonanie techniki dla grupy i zakończyć stację po jej sukcesie.',
      'Dać każdemu możliwość samodzielnego wykonania, obserwować, korygować i pozwolić powtórzyć.',
      'Przejść do testu pisemnego, a ćwiczenie zostawić wyłącznie osobom, które popełnią błąd.',
      'Zalecać samodzielny trening po kursie bez sprawdzenia wykonania podczas zajęć.'
    ], correctIndex: 1
  },
  {
    id: 'sk-028', category: 'Kontrola i instruktaż', source: 'SK-03 §17, §19',
    prompt: 'Podczas ćwiczenia jeden uczestnik wykonuje technikę nieprawidłowo; pozostaje aktywne krwawienie. Jaka powinna być reakcja instruktora?',
    options: [
      'Zaliczyć ćwiczenie za samą próbę.',
      'Wskazać błąd krytyczny, skorygować go i doprowadzić do ponownego wykonania.',
      'Zakończyć stację bez komentarza, by nie opóźniać grupy.',
      'Podać wyłącznie punktową ocenę bez poprawy techniki.'
    ], correctIndex: 1
  },
  {
    id: 'sk-029', category: 'Kontrola i instruktaż', source: 'SK-02 §11; SK-03 §18, §21',
    prompt: 'Jak standard odróżnia ocenę uczestnika kursu podstawowego od weryfikacji kandydata na instruktora?',
    options: [
      'Obie grupy kończą taki sam formalny egzamin pisemny zamiast oceny działania w praktyce.',
      'Uczestnik jest oceniany na bieżąco podczas ćwiczeń; formalna weryfikacja dotyczy ścieżki instruktorskiej.',
      'Uczestnik podstawowy jest oceniany wyłącznie po kursie, a kandydat na instruktora nie podlega weryfikacji.',
      'Uczestnika podstawowego ocenia się tylko z teorii, a instruktora tylko po liczbie przeprowadzonych kursów.'
    ], correctIndex: 1
  },
  {
    id: 'sk-030', category: 'Kontrola i instruktaż', source: 'SK-03 §20, §22',
    prompt: 'Instruktor ma starsze slajdy, a standard programu został zaktualizowany. Co powinien zrobić przed prowadzeniem kolejnych zajęć?',
    options: [
      'Prowadzić według starszych materiałów, bo autoryzacja nigdy nie wymaga aktualizacji.',
      'Zapoznać się z aktualną wersją standardu i prowadzić zajęcia zgodnie z nią oraz oficjalnymi materiałami.',
      'Dodać własną sprzeczną procedurę, jeśli jest efektowna.',
      'Zrezygnować z obserwacji i korekty ćwiczeń.'
    ], correctIndex: 1
  }
]);
