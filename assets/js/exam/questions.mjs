/*
 * Autorskie pytania do roboczego podglądu testu instruktorskiego SKS.
 * Źródła i uzasadnienia są informacją redakcyjną, nie częścią interfejsu.
 * PUBLICZNE repozytorium zawiera ten plik i klucz; nie używać go do
 * certyfikacji przed przeniesieniem pytań i oceniania na serwer.
 * Wersja pytań: 2; przed użyciem kwalifikacyjnym wymagany przegląd kliniczny.
 */
export const QUESTION_BANK = Object.freeze([
  {
    id: 'sk-001', category: 'Rozpoznanie i bezpieczeństwo', source: 'SK-03 §4',
    prompt: 'Po skaleczeniu przedramienia rękaw szybko nasiąka krwią, a pod poszkodowanym tworzy się kałuża. Poszkodowany jest przytomny, lecz nie widać pulsującego strumienia. Jak ocenić sytuację?',
    options: [
      'Odłożyć działanie do czasu odsłonięcia i rozpoznania rodzaju uszkodzonego naczynia.',
      'Uznać, że przytomność wyklucza krwotok wymagający pilnej kontroli.',
      'Potraktować obraz jako potencjalnie zagrażający życiu i rozpocząć kontrolę krwawienia.',
      'Najpierw ocenić ciśnienie tętnicze, aby ustalić, czy ucisk jest konieczny.'
    ],
    correctIndex: 2,
    rationale: 'O skali zagrożenia świadczą obfity wypływ i szybkie przesiąkanie odzieży, niezależnie od koloru krwi i przytomności.'
  },
  {
    id: 'sk-002', category: 'Rozpoznanie i bezpieczeństwo', source: 'SK-03 §14',
    prompt: 'Świadek widzi osobę z mocno krwawiącą nogą w zadymionym pomieszczeniu. Poszkodowany odpowiada i może się poruszać. Jak świadek powinien zacząć pomagać?',
    options: [
      'Z bezpiecznego miejsca polecić wyjście ze strefy zagrożenia i ucisk rany, a następnie wezwać pomoc.',
      'Wejść do zadymionego pomieszczenia, założyć opatrunek i dopiero potem ocenić zagrożenie.',
      'Pozostać przy wejściu i czekać, nie kierując żadnych działań poszkodowanego.',
      'Wejść tylko po rękawiczki i wrócić po ich założeniu, niezależnie od rozwoju sytuacji.'
    ],
    correctIndex: 0,
    rationale: 'Bezpieczeństwo dojścia i możliwość samopomocy wyprzedzają bezpośrednie działanie świadka w aktywnym zagrożeniu.'
  },
  {
    id: 'sk-003', category: 'Rozpoznanie i bezpieczeństwo', source: 'SK-03 §5, §14',
    prompt: 'Jesteś sam przy poszkodowanym z obfitym krwawieniem. Miejsce jest bezpieczne, masz telefon i możesz połączyć się w trybie głośnomówiącym. Jak połączyć tamowanie z wezwaniem pomocy?',
    options: [
      'Wykonać telefon, kończąc rozmowę przed rozpoczęciem ucisku.',
      'Utrzymywać ucisk i odłożyć wezwanie pomocy do czasu przyjazdu innego świadka.',
      'Zająć się wyłącznie fotografowaniem rany, aby opisać ją dyspozytorowi.',
      'Rozpocząć ucisk i możliwie wcześnie wezwać pomoc w trybie głośnomówiącym.'
    ],
    correctIndex: 3,
    rationale: 'Przy jednym ratowniku dostępny telefon głośnomówiący pozwala równolegle utrzymywać ucisk i uruchomić pomoc.'
  },
  {
    id: 'sk-004', category: 'Rozpoznanie i bezpieczeństwo', source: 'SK-03 §4, §12',
    prompt: 'Po odsłonięciu nogi widać niewielkie sączenie z łydki i obfity wypływ krwi z rany uda. Który uraz wymaga pierwszego działania?',
    options: [
      'Rana łydki, ponieważ łatwiej ją szybko zaopatrzyć.',
      'Rana uda, ponieważ odpowiada za intensywne krwawienie.',
      'Obie rany jednocześnie, po równo rozkładając nacisk dłoni.',
      'Najpierw żadna; trzeba ustalić czas powstania obu ran.'
    ],
    correctIndex: 1,
    rationale: 'Najpierw kontroluje się źródło ciężkiego krwawienia, po czym ocenia pozostałe obrażenia.'
  },
  {
    id: 'sk-005', category: 'Ucisk i opatrunek', source: 'SK-03 §2.3, §5',
    prompt: 'Krew intensywnie przesiąka przez nogawkę. W tej chwili nie masz fabrycznej opaski ani nożyczek, ale możesz dotrzeć dłonią do miejsca krwawienia przez spodnie. Co robisz najpierw?',
    options: [
      'Rozcinasz lub zsuwasz spodnie przed rozpoczęciem jakiegokolwiek ucisku.',
      'Mocno uciskasz miejsce krwawienia przez odzież, a następnie uzyskujesz dostęp do rany.',
      'Zakładasz luźny opatrunek na odzież i czekasz na ocenę rany przez ZRM.',
      'Uciskasz kończynę powyżej rany bez nacisku na miejsce krwawienia.'
    ],
    correctIndex: 1,
    rationale: 'Brak pełnego dostępu nie powinien opóźniać mocnego ucisku bezpośredniego; ranę odsłania się, gdy jest to możliwe.'
  },
  {
    id: 'sk-006', category: 'Ucisk i opatrunek', source: 'SK-03 §5, §19',
    prompt: 'Na trenażerze kursant uciska skórę obok rany. Mimo dużej siły nacisku krew nadal wypływa ze środka rany. Którą zmianę trzeba wprowadzić?',
    options: [
      'Zachować miejsce nacisku i wydłużyć czas, ponieważ sama siła wystarczy.',
      'Dodać materiał na powierzchni bez zmiany miejsca nacisku.',
      'Przenieść nacisk dalej od rany, aby nie nasilać wypływu.',
      'Przenieść mocny, ciągły ucisk bezpośrednio na źródło krwawienia.'
    ],
    correctIndex: 3,
    rationale: 'Nacisk obok źródła nie zapewnia kompresji miejsca krwawienia mimo dużej siły.'
  },
  {
    id: 'sk-007', category: 'Ucisk i opatrunek', source: 'SK-03 §5, §12',
    prompt: 'Kursant co kilka sekund unosi dłoń i opatrunek, żeby obejrzeć dno mocno krwawiącej rany. Jak powinien sprawdzać efekt bez osłabiania działania?',
    options: [
      'Utrzymywać ciągły ucisk i obserwować, czy świeża krew nadal wydostaje się spod materiału.',
      'Odrywać materiał po każdym ucisku, bo tylko tak można sprawdzić dno rany.',
      'Zamienić ucisk na samo oglądanie rany, gdy materiał zacznie nasiąkać.',
      'Ocenić wyłącznie kolor zużytego opatrunku po zakończeniu ćwiczenia.'
    ],
    correctIndex: 0,
    rationale: 'Ocena trwającego krwawienia nie wymaga ciągłego zdejmowania skutecznie dociskanego materiału.'
  },
  {
    id: 'sk-008', category: 'Ucisk i opatrunek', source: 'SK-03 §8, §12',
    prompt: 'Ucisk dłonią zatrzymał krwawienie z rany przedramienia. Zakładany następnie opatrunek ma umożliwić utrzymanie uzyskanego efektu. Co jest jego najważniejszą cechą?',
    options: [
      'Pokrywa ranę grubą warstwą, nawet jeśli nie wytwarza nacisku.',
      'Pozwala często odkrywać ranę bez zdejmowania całego bandaża.',
      'Utrzymuje nacisk na miejsce krwawienia i pozwala kontrolować efekt.',
      'Jest ciasny po obu stronach rany, lecz omija samo miejsce urazu.'
    ],
    correctIndex: 2,
    rationale: 'Opatrunek uciskowy ma utrzymywać nacisk w miejscu krwawienia; samo zakrycie rany nie wystarcza.'
  },
  {
    id: 'sk-009', category: 'Ucisk i opatrunek', source: 'SK-03 §6, §7, §15',
    prompt: 'Przy ciężko krwawiącej ranie nie ma apteczki ani rękawiczek. Dostępne są czysta koszulka i nieprzepuszczalna torba foliowa. Jaką pomoc przewiduje program?',
    options: [
      'Poczekać na rękawiczki, ponieważ bez nich nie można ucisnąć rany.',
      'Wykonać opaskę ze skręconej koszulki, aby zwolnić obie ręce.',
      'Przyłożyć koszulkę bez nacisku, aby ograniczyć kontakt z krwią.',
      'Rozważyć torbę jako barierę i mocno uciskać ranę przez odpowiedni materiał.'
    ],
    correctIndex: 3,
    rationale: 'Dostępna bariera i materiał mogą pomóc w wykonaniu skutecznego ucisku bez uczenia improwizowanej opaski.'
  },
  {
    id: 'sk-010', category: 'Pakowanie ran', source: 'SK-03 §9',
    prompt: 'Głęboka rana pachwiny silnie krwawi mimo ucisku powierzchniowego. Masz gazę, a zwykłej opaski kończynowej nie można skutecznie założyć na to miejsce. Jakie działanie odpowiada kursowi?',
    options: [
      'Założyć opaskę na najbliższy fragment uda, bez zmiany sposobu ucisku pachwiny.',
      'Przyłożyć gazę na skórę obok rany i pozostawić ją bez nacisku.',
      'Wypełnić ranę przy źródle krwawienia, a następnie utrzymywać odpowiedni ucisk.',
      'Odstąpić od miejscowego tamowania, ponieważ opaska kończynowa nie pasuje.'
    ],
    correctIndex: 2,
    rationale: 'Odpowiednia głęboka rana pachwiny wymaga kompresji źródła przez pakowanie i utrzymanie nacisku.'
  },
  {
    id: 'sk-011', category: 'Pakowanie ran', source: 'SK-03 §9, §19',
    prompt: 'Podczas ćwiczenia pakowania głębokiej rany kursant pozostawia gazę tylko przy jej wejściu. Trenażer nadal pokazuje krwawienie z głębi. Co instruktor powinien skorygować?',
    options: [
      'Doprowadzenie materiału do źródła, pełne wypełnienie przestrzeni i późniejszy ucisk.',
      'Zwiększenie nacisku tylko na skórę wokół rany, bez zmiany ułożenia gazy.',
      'Dodanie kolejnej warstwy opatrunku na wierzchu bez wypełnienia głębi rany.',
      'Dłuższe utrzymanie obecnego pakowania bez ponownego wykonania techniki.'
    ],
    correctIndex: 0,
    rationale: 'Pakowanie powierzchniowe pozostawia źródło bez kompresji i jest błędem krytycznym.'
  },
  {
    id: 'sk-012', category: 'Pakowanie ran', source: 'SK-03 §9, §10',
    prompt: 'Kandydat wkłada gazę hemostatyczną do odpowiedniej rany, po czym natychmiast puszcza ucisk, licząc na samo działanie materiału. Jakiej korekty należy od niego wymagać?',
    options: [
      'Zastąpienia ucisku samym opatrunkiem uciskowym tuż po włożeniu gazy.',
      'Utrzymania nacisku tylko na brzegach rany, aby nie poruszyć materiału.',
      'Odczekania na działanie materiału bez nacisku, a następnie oceny rany.',
      'Utrzymania odpowiedniego ucisku zgodnie z użytym materiałem i sprawdzenia efektu.'
    ],
    correctIndex: 3,
    rationale: 'Materiał hemostatyczny nie zastępuje techniki ani ucisku wymaganego przez dany produkt.'
  },
  {
    id: 'sk-013', category: 'Pakowanie ran', source: 'SK-03 §9',
    prompt: 'Na stacji są dwie rany: płytka, rozległa rana skóry uda oraz głęboka, silnie krwawiąca rana pachy. Którą z nich można pakować gazą w ramach nauczanej techniki?',
    options: [
      'Przy obu, ponieważ głębokość nie zmienia zastosowania pakowania.',
      'Przy głębokiej ranie pachy, jeśli materiał może dosięgnąć źródła krwawienia.',
      'Wyłącznie przy płytkiej ranie uda, ponieważ jest łatwiejsza do odsłonięcia.',
      'Przy żadnej, ponieważ pakowanie dotyczy tylko ran poniżej kolana.'
    ],
    correctIndex: 1,
    rationale: 'Pakowanie służy kompresji źródła w odpowiedniej głębokiej ranie, nie rutynowemu wypełnianiu płytkich ran.'
  },
  {
    id: 'sk-014', category: 'Pakowanie ran', source: 'SK-03 §6, §9, §10',
    prompt: 'Głęboka rana pachwiny wymaga pilnego pakowania. Na miejscu jest zwykła gaza, a gaza hemostatyczna dotrze dopiero później. Co jest właściwą decyzją?',
    options: [
      'Wstrzymać pakowanie do czasu przywiezienia gazy hemostatycznej.',
      'Ograniczyć się do luźnego osłonięcia rany, bo zwykła gaza nie wywiera ucisku.',
      'Użyć dostępnej gazy do pakowania i ucisku, oceniając zatrzymanie krwawienia.',
      'Zastąpić gazę bandażem obwiązanym wokół uda bez nacisku na ranę.'
    ],
    correctIndex: 2,
    rationale: 'Odpowiedni dostępny materiał może zapewnić kompresję; nie czeka się bezczynnie na opatrunek hemostatyczny.'
  },
  {
    id: 'sk-015', category: 'Opaska uciskowa', source: 'SK-03 §11; SK-02 §8',
    prompt: 'Poszkodowany ma niemal amputowane podudzie i obfite krwawienie. Odpowiednia fabryczna opaska jest przy poszkodowanym. Jakie działanie ma pierwszeństwo?',
    options: [
      'Bezzwłoczne założenie opaski na kończynie i dokręcenie jej do ustania krwawienia.',
      'Pakowanie rany przed sięgnięciem po opaskę, niezależnie od nasilenia krwawienia.',
      'Długotrwały ucisk samym opatrunkiem i ocena opaski dopiero przy przekazaniu ZRM.',
      'Luźne zabezpieczenie opaski, aby możliwe było częste oglądanie rany.'
    ],
    correctIndex: 0,
    rationale: 'Przy oczywistym ciężkim krwotoku z niemal amputowanej kończyny nie opóźnia się dostępnej opaski.'
  },
  {
    id: 'sk-016', category: 'Opaska uciskowa', source: 'SK-03 §11; doprecyzowanie położenia w SK-03 EN 0.9',
    prompt: 'Rana przedramienia silnie krwawi. Kursant chce założyć fabryczną opaskę dokładnie na staw łokciowy, bo tam wypada odległość odmierzona od rany. Co powinien zrobić?',
    options: [
      'Pozostawić ją na stawie, jeśli mocno dociśnie mechanizm.',
      'Przesunąć ją poniżej rany, aby ominąć staw.',
      'Zastąpić opaskę opatrunkiem nawet wtedy, gdy krwotok pozostaje nieopanowany.',
      'Przesunąć ją wyżej na ramię, poza staw, i dokręcić do zatrzymania krwawienia.'
    ],
    correctIndex: 3,
    rationale: 'Opaski nie umieszcza się na stawie ani poniżej źródła; skuteczność potwierdza ustanie krwawienia.'
  },
  {
    id: 'sk-017', category: 'Opaska uciskowa', source: 'SK-03 §11, §12; doprecyzowanie w SK-03 EN 0.9',
    prompt: 'Kursant nakłada opaskę na gruby, wielokrotnie złożony rękaw kurtki. Przed dokręceniem widzi, że materiał tworzy nierówną warstwę pod paskiem. Jak najlepiej przygotować miejsce założenia?',
    options: [
      'Pozostawić fałdy i skrócić czas oceny skuteczności opaski.',
      'Usunąć grube fałdy lub odsłonić ramię, umieścić opaskę prawidłowo i sprawdzić efekt.',
      'Przenieść opaskę na przedramię poniżej rany, gdzie rękaw jest cieńszy.',
      'Dodać kolejną warstwę odzieży, aby opaska nie uciskała bezpośrednio kończyny.'
    ],
    correctIndex: 1,
    rationale: 'Grube fałdy utrudniają właściwą kompresję; jeśli warunki pozwalają, usuwa się przeszkodę przed oceną efektu.'
  },
  {
    id: 'sk-018', category: 'Opaska uciskowa', source: 'SK-03 §11, §12',
    prompt: 'Na trenażerze kursant umieścił opaskę na kończynie, ale przed użyciem mechanizmu pozostawił wyraźny luz na pasku. Jaki błąd trzeba skorygować teraz?',
    options: [
      'Rozpocząć dokręcanie bez zmiany ułożenia paska i ocenić wynik na końcu.',
      'Zabezpieczyć mechanizm przed dokręceniem, aby utrzymać położenie opaski.',
      'Napiąć pasek, dokręcić mechanizm do zatrzymania krwawienia i sprawdzić efekt.',
      'Dołożyć drugą opaskę, pozostawiając luz w pierwszej opasce.'
    ],
    correctIndex: 2,
    rationale: 'Wstępne napięcie paska jest potrzebne, aby dokręcenie mechanizmu mogło skutecznie zatrzymać krwawienie.'
  },
  {
    id: 'sk-019', category: 'Opaska uciskowa', source: 'SK-03 §11',
    prompt: 'Pierwsza fabryczna opaska jest umieszczona prawidłowo i dokręcona do granicy działania, ale z rany kończyny nadal wypływa krew. Dostępna jest druga odpowiednia opaska. Co teraz?',
    options: [
      'Zastosować drugą opaskę bezpośrednio powyżej pierwszej i ponownie sprawdzić krwawienie.',
      'Odczekać kilka minut, ponieważ samo umieszczenie pierwszej opaski kończy interwencję.',
      'Poluzować pierwszą opaskę, by przywrócić krążenie przed kolejną próbą.',
      'Założyć drugą opaskę poniżej rany, aby równomiernie rozłożyć nacisk.'
    ],
    correctIndex: 0,
    rationale: 'Gdy prawidłowej pierwszej opaski nie da się już skutecznie poprawić, druga odpowiednia opaska może zatrzymać krwawienie.'
  },
  {
    id: 'sk-020', category: 'Opaska uciskowa', source: 'SK-03 §11; doprecyzowanie w SK-03 EN 0.9',
    prompt: 'Opaska zatrzymała ciężkie krwawienie z kończyny. Poszkodowany zgłasza ból i prosi, by ją na chwilę poluzować przed przyjazdem ZRM. Jaka odpowiedź odpowiada nauczanej opiece?',
    options: [
      'Poluzować ją na kilka sekund i ponownie dokręcić, jeśli pojawi się krew.',
      'Zdjąć ją po ustaniu krwawienia, a na ranę założyć zwykły opatrunek.',
      'Pozostawić ją luźniej, jeśli rana nie krwawi bezpośrednio po zmianie.',
      'Pozostawić skuteczną opaskę na miejscu, monitorować krwawienie i przekazać informację ZRM.'
    ],
    correctIndex: 3,
    rationale: 'Ból nie jest powodem do poluzowania skutecznej opaski przez uczestnika kursu podstawowego.'
  },
  {
    id: 'sk-021', category: 'Opaska uciskowa', source: 'SK-03 §11, §13; SK-02 §8',
    prompt: 'Po założeniu opaski krwawienie ustało. Poszkodowany zostaje przekazany zespołowi ratownictwa. Która informacja o interwencji jest szczególnie ważna?',
    options: [
      'Wyłącznie kolor opakowania i marka opaski.',
      'Miejsce założenia, czas jej założenia i wynik kontroli krwawienia.',
      'Jedynie czas przyjazdu zespołu, bez danych o opasce.',
      'Sama liczba wykonanych obrotów mechanizmu opaski.'
    ],
    correctIndex: 1,
    rationale: 'Miejsce, czas i skuteczność interwencji są potrzebne zespołowi przejmującemu opiekę.'
  },
  {
    id: 'sk-022', category: 'Dobór techniki', source: 'SK-03 §5, §8, §11',
    prompt: 'Z płytkiej rany łydki krew wypływa umiarkowanie. Mocny ucisk szybko zatrzymuje krwawienie i może być utrzymany opatrunkiem uciskowym. Który plan jest najbardziej odpowiedni?',
    options: [
      'Wypełnić płytką ranę gazą, a potem ocenić, czy krwawienie było ciężkie.',
      'Założyć opaskę przed oceną działania skutecznego ucisku.',
      'Utrzymać miejscowy nacisk opatrunkiem i kontrolować, czy krwawienie nie wraca.',
      'Zrezygnować z ucisku po pierwszym zatrzymaniu krwi i zostawić ranę odkrytą.'
    ],
    correctIndex: 2,
    rationale: 'Skuteczny miejscowy ucisk można utrzymać opatrunkiem; opaska nie jest automatyczna przy każdym krwawieniu.'
  },
  {
    id: 'sk-023', category: 'Dobór techniki', source: 'SK-03 §11; SK-02 §8',
    prompt: 'Rana uda powoduje intensywny wypływ krwi. Bezpośredni ucisk nie opanował krwawienia; masz przy sobie fabryczną opaskę. Co jest właściwym następnym działaniem?',
    options: [
      'Założyć opaskę na kończynę, dokręcić do ustania krwawienia i sprawdzić wynik.',
      'Kontynuować ten sam nieskuteczny ucisk bez zmiany działania do przyjazdu ZRM.',
      'Założyć tylko luźny opatrunek, aby nie zwiększać bólu poszkodowanego.',
      'Rozpocząć ocenę rodzaju uszkodzonego naczynia przed wyborem techniki.'
    ],
    correctIndex: 0,
    rationale: 'Przy ciężkim krwotoku z kończyny, którego ucisk nie opanował, dostępna opaska jest właściwą następną interwencją.'
  },
  {
    id: 'sk-024', category: 'Dobór techniki', source: 'SK-03 §11, §12; doprecyzowanie w SK-03 EN 0.9',
    prompt: 'Po urazie tej samej nogi krwawią rana łydki i rana w połowie uda. Opaska umieszczona tylko nad raną łydki zatrzymała krwawienie z łydki, lecz rana uda nadal mocno krwawi. Co trzeba zmienić?',
    options: [
      'Dokręcić opaskę na łydce, nie sprawdzając położenia drugiej rany.',
      'Zasłonić ranę uda opatrunkiem bez ucisku i uznać działanie za zakończone.',
      'Poluzować opaskę przy łydce, by sprawdzić, czy krwawienie uda ustąpi.',
      'Skontrolować oba źródła i założyć odpowiednią opaskę powyżej rany uda.'
    ],
    correctIndex: 3,
    rationale: 'Opaska poniżej bardziej proksymalnej rany nie kontroluje jej krwawienia; trzeba objąć interwencją wszystkie źródła.'
  },
  {
    id: 'sk-025', category: 'Dobór techniki', source: 'SK-03 §9, §11, §12',
    prompt: 'Opaska skutecznie zatrzymała krwawienie z łydki. Podczas dalszej oceny odkrywasz osobną głęboką, silnie krwawiącą ranę pachy. Jak postąpić z nowym źródłem?',
    options: [
      'Dokręcać opaskę na nodze do czasu ustania krwawienia z pachy.',
      'Zastosować ucisk na ranę pachy i, jeśli jest odpowiednia do pakowania, wypełnić ją i dalej uciskać.',
      'Pozostać przy ocenie łydki, ponieważ opaska rozwiązuje problem wszystkich zewnętrznych krwotoków.',
      'Założyć kolejną zwykłą opaskę kończynową wokół tułowia pod pachą.'
    ],
    correctIndex: 1,
    rationale: 'Każde źródło wymaga osobnej kontroli; opaska na nodze nie oddziałuje na głęboką ranę pachy.'
  },
  {
    id: 'sk-026', category: 'Ponowna ocena', source: 'SK-03 §12, §13',
    prompt: 'Głęboka rana pachwiny została zapakowana i przestała krwawić. Podczas przekładania poszkodowanego spod opatrunku znów pojawia się świeża krew. Jaka jest właściwa reakcja?',
    options: [
      'Uznać to za krew pozostałą z wcześniejszego krwawienia i odłożyć ocenę do transportu.',
      'Zdjąć cały materiał i pozostawić ranę bez nacisku, by ocenić ją od początku.',
      'Natychmiast przywrócić mocny ucisk, ocenić źródło i poprawić nieskuteczną interwencję.',
      'Założyć zwykłą opaskę kończynową na udo bez oceny rany pachwiny.'
    ],
    correctIndex: 2,
    rationale: 'Świeże krwawienie po przeniesieniu wymaga natychmiastowej ponownej kontroli i korekty.'
  },
  {
    id: 'sk-027', category: 'Ponowna ocena', source: 'SK-03 §16',
    prompt: 'Po opanowaniu krwawienia poszkodowany leży na mokrym betonie, a jego odzież jest wilgotna. Jak ograniczyć dalszą utratę ciepła bez zaniedbania kontroli rany?',
    options: [
      'Odizolować od podłoża, osłonić przed wilgocią i wiatrem oraz nadal obserwować krwawienie.',
      'Pozostawić na podłożu i całkowicie odkrytego, aby stale widzieć każdą część ciała.',
      'Zająć się wyłącznie zmianą opatrunku, odkładając ochronę cieplną do transportu.',
      'Zakryć ranę i przerwać obserwację, ponieważ wcześniejsza hemostaza wystarcza.'
    ],
    correctIndex: 0,
    rationale: 'Po opanowaniu bezpośredniego zagrożenia należy ograniczać wychłodzenie i dalej kontrolować efekt.'
  },
  {
    id: 'sk-028', category: 'Prowadzenie ćwiczeń', source: 'SK-03 §17, §18',
    prompt: 'Na stacji kursu podstawowego jedna osoba prawidłowo założyła opaskę, a pięciu pozostałych uczestników obserwowało pokaz. Czego potrzeba przed zakończeniem tej stacji?',
    options: [
      'Zaliczyć całej grupie umiejętność, skoro poprawne wykonanie zostało pokazane.',
      'Poprosić wyłącznie ochotnika o jeszcze jedno powtórzenie przy całej grupie.',
      'Zastąpić dalszą praktykę pytaniem ustnym skierowanym do każdej osoby.',
      'Dać każdemu możliwość samodzielnego wykonania z obserwacją i korektą.'
    ],
    correctIndex: 3,
    rationale: 'Standard wymaga samodzielnego wykonania techniki przez każdego uczestnika i bieżącej korekty.'
  },
  {
    id: 'sk-029', category: 'Prowadzenie ćwiczeń', source: 'SK-03 §19',
    prompt: 'Uczestnik sprawnie i zgodnie z kolejnością zakłada opaskę na trenażer, ale krwawienie nie ustaje. Jak instruktor powinien zakończyć ocenę tego wykonania?',
    options: [
      'Zaliczyć próbę, ponieważ kolejność czynności była poprawna.',
      'Wskazać brak skuteczności jako błąd krytyczny, skorygować technikę i polecić powtórzenie.',
      'Zaliczyć próbę po dopisaniu uwagi, bez dalszej pracy na trenażerze.',
      'Przenieść ocenę na pytanie o teorię opasek, bez sprawdzania efektu na trenażerze.'
    ],
    correctIndex: 1,
    rationale: 'Utrzymujące się krwawienie jest błędem krytycznym, którego nie zastępuje poprawna kolejność ruchów.'
  },
  {
    id: 'sk-030', category: 'Prowadzenie ćwiczeń', source: 'SK-03 §20, §22',
    prompt: 'Instruktor ma starsze slajdy zalecające procedurę sprzeczną z aktualnym standardem SKS. Ma poprowadzić następny kurs. Co powinien zrobić?',
    options: [
      'Pokazać oba warianty bez wskazania, który obowiązuje w programie.',
      'Pozostać przy starszych slajdach, jeśli wcześniej prowadził według nich kurs.',
      'Przygotować zajęcia według aktualnego standardu i oficjalnych materiałów.',
      'Pominąć temat procedury w części praktycznej, ale zostawić go na slajdach.'
    ],
    correctIndex: 2,
    rationale: 'Instruktor odpowiada za zgodność kursu z aktualnym standardem i oficjalnymi materiałami.'
  }
]);
