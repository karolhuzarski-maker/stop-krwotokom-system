/* Admin diagnostics. No account actions or email dispatch from this view. */
window.SKSPilot7 = (() => {
  'use strict';
  let until = 0;
  const labels = {
    account:'Dane i licencja', pl:'Legitymacja PL', en:'Legitymacja EN', qr:'Rejestr QR',
    materials:'Materiały', pdf:'Certyfikaty PDF', courses:'Rejestracja szkolenia'
  };
  const names = {
    active:'Aktywne', held:'Ograniczone', expired:'Licencja wygasła', disabled:'Nieaktywne',
    first_login:'Oczekuje na pierwsze logowanie', pending:'Oczekuje', missing:'Brak',
    stripe:'Stripe', cash:'Gotówka', transfer:'Przelew', waiver:'Bez opłaty',
    sending:'Wysyłanie', accepted:'Przyjęto do wysyłki', delayed:'Opóźnienie', delivered:'Dostarczono',
    failed:'Niepowodzenie', bounced:'Wiadomość zwrócona', suppressed:'Wysyłka wstrzymana', review:'Do sprawdzenia',
    running:'W toku', waiting:'Do rozpoczęcia', passed:'Zdany', retake:'Poprawka', saved:'Zapisane',
    before:'Przed rozpoczęciem', legacy:'Wcześniejszy formularz', attached:'Załączono', correction:'Do poprawy',
    external:'Poza portalem', approved:'Zatwierdzono', retry:'Do wyjaśnienia', declined:'Odrzucono',
    unknown:'Brak potwierdzenia', rejected:'Wysyłka odrzucona', service:'Kontrola usług'
  };
  const issues = {
    worker:'Brak bieżącego potwierdzenia pracy wysyłki. Sprawdź kolejkę zaproszeń.',
    expiry:'Automatyczna obsługa terminów egzaminu jest nieaktywna.',
    orphan:'Płatność wymaga sprawdzenia. Brak przypisanego zaproszenia.',
    review:'Sprawdź płatność powiązaną z zaproszeniem.', library:'Sprawdź komplet plików i dostęp do materiałów.',
    verification:'Sprawdź uprawnienia do weryfikacji QR.', form:'Sprawdź uprawnienia do rejestracji szkoleń.',
    name:'Po rozpoczęciu testu brakuje imienia lub nazwiska.',
    no_queue:'Brak zaproszenia w kolejce od co najmniej 15 minut.', queue_stuck:'Wysyłka trwa co najmniej 15 minut.',
    mail_failed:'Wysyłka zaproszenia nie powiodła się.', mail_review:'Sprawdź wysyłkę zaproszenia w Resend.',
    mail_bounced:'Serwer pocztowy zwrócił zaproszenie.', mail_suppressed:'Dostawca wstrzymał wysyłkę.',
    mail_delayed:'Zaproszenie jest opóźnione.', no_receipt:'Od 30 minut brak potwierdzenia doręczenia zaproszenia.',
    approval:'Sprawdź stan decyzji w Centrali.', not_active:'Brak aktywnego konta po zatwierdzeniu.',
    notice_failed:'Wysyłka po zatwierdzeniu została odrzucona.', notice_unclear:'Nieznany wynik wysyłki po decyzji.',
    notice_unseen:'Brak informacji o wysyłce po decyzji. Sprawdź Resend przed ponowieniem.',
    account:'Sprawdź kompletność profilu i licencję.', qr:'Wynik weryfikacji QR nie zgadza się z rejestrem.',
    card:'Brak kodu legitymacji.'
  };
  const tabs = {account:'Konta', flow:'Powiadomienia', service:'Usługi', history:'Historia'};
  const date = new Intl.DateTimeFormat('pl-PL', {
    day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit', timeZone:'Europe/Warsaw'
  });
  const fmt = t => t && Number.isFinite(Date.parse(t)) ? date.format(new Date(t)) : '—';
  const esc = v => String(v ?? '—').replace(/[&<>"']/g, c => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[c]);
  const label = v => Object.hasOwn(names, v) ? names[v] : '—';
  const why = v => Object.hasOwn(issues, v) ? issues[v] :
    'Sprawdź pliki w sekcji Usługi · ' + (labels[String(v).slice(5)] || 'portal');
  const pill = (s, tone='') => '<span class="d7-tag '+tone+'">'+esc(s)+'</span>';
  const list = entries => '<dl>'+entries.map(([key,val,time]) =>
    '<div><dt>'+esc(key)+'</dt><dd>'+esc(val)+(time ? '<small>'+esc(fmt(time))+'</small>' : '')+'</dd></div>'
  ).join('')+'</dl>';
  const yn = value => value == null ? 'W trakcie' : value ? 'OK' : 'Sprawdź';
  const ready = d => Object.keys(labels).filter(k => d.tests?.[k] === true).length;
  const score = row => row.alerts.some(a => a.confirmed) ? 2 : row.alerts.length ? 1 : 0;
  const title = row => row.kind === 'flow' ? (row.label || 'Zgłoszenie')+' · #'+row.no :
    row.label || (row.kind === 'service' ? 'Portal SKS' : 'Konto #'+row.no);
  function card(row, report) {
    const d = row.data;
    const severity = score(row);
    let status, detail;
    if (row.kind === 'account') {
      status = d.status === 'active' ? ready(d)+'/7' : label(d.status);
      detail = list([['Stan konta', label(d.status), d.changed],
        ['Logowanie odnotowane', d.login ? 'Tak' : 'Jeszcze nie'],
        ['Wydanie legitymacji', fmt(d.issued)],
        ...(d.status === 'active' ? Object.entries(labels).map(([k,v])=>[v,yn(d.tests[k])]) : [])]);
    } else if (row.kind === 'flow') {
      status = label(d.mail)+' · '+label(d.exam);
      const notice = d.notice ? label(d.notice) : d.decision !== 'approved' ? '—' :
        (d.observedApproval ? 'Brak informacji z panelu' : 'Decyzja sprzed pilotażu');
      detail = list([
        ['Zgłoszenie w SKS', label(d.source)+(d.years===3 ? ' · 3 lata' : ' · 1 rok'), d.created],
        ['Weryfikacja płatności', d.review ? 'Wymaga sprawdzenia' : 'Brak zgłoszonego problemu'],
        ['Kolejka', d.queued ? (d.initial ? 'Zaproszenie' : 'Ponowienie') : 'Brak', d.queued],
        ['Liczba prób wysyłki', d.attempts ?? 0, d.firstTry],
        ['Zaproszenie na egzamin', label(d.mail), d.providerAt],
        ['Test · próba '+(d.attempt || 1), label(d.exam), d.finished || d.started],
        ['Imię i nazwisko', label(d.name)], ['Dokument', label(d.proof)],
        ['Decyzja Centrali', label(d.decision), d.decided],
        ['E-mail po decyzji', notice, d.noticeAt], ['Konto', label(d.account)]
      ]);
    } else {
      const m = report.meta;
      status = (m.probes-m.failed)+'/'+m.total+' plików portalu';
      detail = list([['Obsługa wysyłki',yn(d.mailOk),m.worker], ['Terminy egzaminów',yn(d.expiryOk)],
        ['Płatności do sprawdzenia bez zaproszenia',d.orphan], ['Materiały',d.catalog+'/5'],
        ['Dostęp do materiałów',yn(d.library)], ['Zapis szkolenia',yn(d.courses)],
        ['Weryfikacja QR',yn(d.qr)], ['Sprawdzone pliki',m.probes+'/'+m.total],
        ...report.files.map(f=>['Sprawdź plik',f])]);
    }
    const warnings = row.alerts.map(x => '<p class="d7-alert">'+
      pill(x.confirmed ? 'Potwierdzono' : 'Do ponownej kontroli', x.confirmed ? 'bad' : 'warn')+
      ' '+esc(why(x.code))+' <small>Od '+esc(fmt(x.from))+'</small></p>').join('');
    return '<details class="d7-item" data-num="'+esc(row.no)+'"><summary><strong>'+esc(title(row))+
      '</strong><span>'+esc(status)+'</span>'+(severity ? pill(severity===2 ? 'Sprawdź' : 'Weryfikacja',severity===2 ? 'bad' : 'warn') : '')+
      '</summary>'+warnings+detail+'<small>Ostatnia zmiana w raporcie · '+esc(fmt(row.changed))+'</small></details>';
  }
  function history(r) {
    const byId = new Map(r.rows.map(x=>[x.no,title(x)]));
    const key = e => byId.get(e.seq) || '#'+e.seq;
    const events = r.events.map(e => '<li><strong>'+esc(key(e))+'</strong> · '+esc(why(e.reason))+
      '<small>Od '+esc(fmt(e.since))+(e.confirmed ? ' · potwierdzono '+esc(fmt(e.confirmed)) : '')+
      (e.cleared ? ' · ustąpiło '+esc(fmt(e.cleared)) : '')+'</small></li>').join('');
    const steps = r.log.map(e => '<li><strong>'+esc(key(e))+'</strong> · '+
      esc(e.step.split(' / ').map(label).join(' → '))+'<small>'+esc(fmt(e.observed))+'</small></li>').join('');
    return list([['Kontrole',r.runs],['Błędy skanera',r.errors],['Kontrole dobowe',r.days,r.full],
      ['Rozwiązane alerty',r.summary.closed]])+
      '<h3>Ostatnie sygnały</h3>'+(events ? '<ol>'+events+'</ol>' : '<p>Brak sygnałów.</p>')+
      '<h3>Ostatnie zmiany i kontrole dobowe</h3><ol>'+steps+'</ol>';
  }
  function mount(root, version) {
    if (!root || !window.SKAuth?.diagnostics7) return;
    const valid = () => root.isConnected && current === 'central' && centralDrawVersion === version &&
      window.SKAuth?.getState().isAdmin === true && !document.body.classList.contains('guest-mode');
    if (!valid()) return;
    root.classList.add('card','sk-central-register');
    root.innerHTML = '<details class="d7-shell"><summary><strong>Diagnostyka 24/7</strong>'+
      '<span class="d7-status" role="status"></span></summary>'+
      '<div class="d7-bar"><span></span><button type="button" class="d7-reload">Odśwież</button></div>'+
      '<div class="d7-tabs" role="group" aria-label="Widok diagnostyki">'+
      Object.entries(tabs).map(([k,v])=>'<button type="button" data-tab="'+k+'">'+v+'</button>').join('')+
      '</div><p class="d7-note"></p><input type="search" aria-label="Filtruj widoczne wpisy" autocomplete="off">'+
      '<div class="d7-list"></div></details>';
    const get = q => root.querySelector(q);
    const summary = get('.d7-status'), bar = get('.d7-bar span'), reload = get('.d7-reload');
    const filter = get('input'), area = get('.d7-list'), shell = get('.d7-shell');
    const buttons = [...root.querySelectorAll('[data-tab]')];
    let tab = 'account', report, timer, busy = false;
    function draw() {
      if (!report || !valid()) return;
      buttons.forEach(b => b.setAttribute('aria-pressed',String(b.dataset.tab===tab)));
      filter.hidden = !['account','flow'].includes(tab);
      filter.placeholder = tab === 'account' ? 'Numer instruktora' : 'Fragment adresu lub numer wpisu';
      get('.d7-note').textContent = {
        account:'7/7 oznacza gotowość na podstawie danych, dostępu i plików. Skaner nie loguje się na konta, nie wystawia PDF i nie dodaje kursów.',
        flow:'Od zgłoszenia zapisanego w SKS. Przy zaproszeniu widać ostatni stan u dostawcy. E-mail po decyzji pokazuje wynik z Centrali. Przyjęcie do wysyłki nie potwierdza doręczenia.',
        service:'Dane są sprawdzane co minutę, pliki portalu co 6 godzin. Po wykryciu problemu skaner sprawdza go ponownie po 5 minutach.',
        history:'Czas polski. Po zakończeniu pilotażu w raporcie pozostaną numery wpisów bez oznaczeń kont i adresów.'
      }[tab];
      const expanded = new Set([...area.querySelectorAll('details[open]')].map(e=>e.dataset.num));
      const focused = document.activeElement?.closest('#sk-diag7 .d7-item')?.dataset.num;
      if (tab==='history') {
        area.innerHTML = history(report);
        return;
      }
      const q = filter.hidden ? '' : filter.value.trim().toLowerCase();
      const rows = report.rows.filter(x => x.kind===tab && title(x).toLowerCase().includes(q))
        .sort((a,b)=>score(b)-score(a));
      area.innerHTML = rows.map(x=>card(x,report)).join('') || '<p>Brak pasujących wpisów.</p>';
      for (const el of area.querySelectorAll('details')) {
        el.open = expanded.has(el.dataset.num) || tab==='service';
        if (el.dataset.num===focused) el.querySelector('summary').focus({preventScroll:true});
      }
    }
    function clear() {
      report = null;
      filter.value = '';
      area.replaceChildren();
      bar.textContent = '';
      root.hidden = true;
    }
    async function refresh() {
      if (busy) return;
      clearTimeout(timer);
      if (!valid()) return clear();
      if (document.hidden) {
        timer = setTimeout(refresh, 15000);
        return;
      }
      busy = reload.disabled = true;
      try {
        const r = await window.SKAuth.diagnostics7();
        if (!valid()) return clear();
        if (r.mode==='idle') {
          until = 0;
          clear();
          return;
        }
        if (!['live','end','stale'].includes(r.mode) || !Array.isArray(r.rows)) throw Error();
        until = r.mode==='end' ? 0 : Date.now()+Date.parse(r.until)-Date.parse(r.now);
        const live = r.mode==='live', stale = r.mode==='stale';
        const accounts = r.rows.filter(x=>x.kind==='account' && x.data.status==='active');
        const ok = accounts.filter(x=>ready(x.data)===7).length;
        report = r;
        summary.innerHTML = pill(live ? 'Działa' : stale ? 'Nieaktualne dane' : 'Zakończono',live ? 'good' : stale ? 'bad' : '')+
          pill('Alerty · '+r.summary.open,r.summary.open ? 'bad' : '')+
          (r.summary.repeat ? pill('Do potwierdzenia · '+r.summary.repeat,'warn') : '')+
          '<span>Gotowe konta '+ok+'/'+accounts.length+' · '+esc(fmt(r.checked))+'</span>';
        bar.textContent = 'Tylko podgląd · '+fmt(r.begin)+' – '+fmt(r.until)+' · czas polski';
        get('.d7-tabs').hidden = false;
        get('.d7-note').hidden = false;
        root.hidden = false;
        if (shell.open) draw();
        else area.replaceChildren();
      } catch {
        clear();
        if (valid()) {
          root.hidden = false;
          summary.innerHTML = pill('Brak odczytu','warn');
          bar.textContent = 'Nie udało się odczytać diagnostyki. Spróbuj ponownie.';
          get('.d7-tabs').hidden = get('.d7-note').hidden = filter.hidden = true;
        }
      } finally {
        busy = reload.disabled = false;
        if (valid() && report?.mode!=='end') timer = setTimeout(refresh,60000);
      }
    }
    for (const b of buttons) b.onclick = () => {
      tab = b.dataset.tab;
      filter.value = '';
      draw();
    };
    filter.oninput = draw;
    shell.ontoggle = () => { if (shell.open) draw(); };
    reload.onclick = refresh;
    return refresh();
  }
  async function receipt(exam, result) {
    if (!(Date.now()<until) || !['accepted','rejected','unknown'].includes(result) ||
        !window.SKAuth?.getState().isAdmin) return;
    await window.SKAuth.diagnostics7Receipt(exam,result);
  }
  return Object.freeze({mount,receipt});
})();
