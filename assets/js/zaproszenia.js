'use strict';
// Separate the admin interface from the public landing page and the instructor register.
function drawCentralExamInvitations(version) {
  const box = document.getElementById('sk-central-exam');
  const auth = window.SKAuth;
  const active = () => box.isConnected && current === 'central' &&
    version === centralDrawVersion && auth.getState().isAdmin === true;
  if (!active()) return;
  box.innerHTML = `
    <div class="ex-head"><div><div class="ex-overline">EGZAMIN AUTORYZACYJNY</div>
      <h2>Zaproszenia do egzaminu</h2></div><span class="ex-chip" id="ex-mode">Ładowanie…</span></div>
    <p id="ex-note"></p>
    <form id="ex-create" hidden>
      <label>E-mail kandydata<input type="email" name="recipient" maxlength="254" required autocomplete="off"></label>
      <label>Licencja<select name="years"><option value="1">1 rok</option><option value="3">3 lata</option></select></label>
      <label>Rozliczenie<select name="source"><option value="" selected disabled>Wybierz</option>
        <option value="transfer">Przelew</option><option value="cash">Gotówka</option>
        <option value="waiver">Bez opłaty</option></select></label>
      <button class="button" type="submit" disabled>Zaproś do egzaminu</button>
    </form>
    <div class="ex-meta"><span>30 pytań</span><span>45 minut od rozpoczęcia</span><span>Zaliczenie od 21/30</span><span>2 poprawki • od razu i po 7 dniach</span></div>
    <form id="ex-find"><label class="ex-inside">Historia zaproszeń
      <input type="search" name="query" placeholder="Imię, nazwisko lub e-mail" maxlength="254" autocomplete="off"></label>
      <button class="button secondary" type="submit">Odśwież</button></form>
    <p role="status" id="ex-notice"></p><div id="ex-list"></div>
    <p class="ex-foot">Po zaliczeniu egzaminu o nadaniu uprawnień decyduje Centrala SKS.</p>`;
  const el = id => box.querySelector('#ex-' + id);
  const form = el('create'), send = form.querySelector('button'), find = el('find');
  const address = form.elements.recipient, source = form.elements.source, years = form.elements.years;
  const notice = el('notice'), list = el('list'), search = find.elements.query;
  const sources = { transfer:'Przelew', cash:'Gotówka', waiver:'Bez opłaty', stripe:'Stripe' };
  const labels = { pending:'W kolejce', sending:'Wysyłanie', accepted:'Przyjęto do wysyłki', delayed:'Opóźnienie',
    delivered:'Dostarczono', bounced:'Odbito', suppressed:'Wstrzymano', failed:'Błąd wysyłki', review:'Do sprawdzenia' };
  let report = null, loadId = 0, busy = false, mail = false, pilot = false, previous = null;
  const date = value => new Date(value).toLocaleString('pl-PL', {day:'2-digit', month:'2-digit',year:'numeric',
    hour:'2-digit', minute:'2-digit',timeZone:'Europe/Warsaw'});
  function render(row) {
    const id = mk(row.id), own = pilot && row.pilot, done = !!row.finished_at;
    const pending = ['pending','sending'].includes(row.mail_status);
    const status = done ? (row.correct_count >= 21 ? 'Zaliczony' : 'Niezaliczony') : row.started_at ? 'W toku' : 'Do rozpoczęcia';
    const mark = done ? ' · ' + Number(row.correct_count) + '/30' : '';
    const delivery = row.mail_status ? labels[row.mail_status] || 'Sprawdź wysyłkę' : 'Bez wysyłki';
    const retry = !!row.retry_at && done;
    const history = (row.past_results || []).map(r=>'Próba '+Number(r.attempt_no)+' · '+Number(r.score)+'/30 · '+mk(date(r.finished_at))).join('<br>');
    const when = retry ? (row.can_retry ? 'Poprawka '+Number(row.attempt_no)+' dostępna' :
      'Poprawka 2 od ' + mk(new Date(Math.ceil(Date.parse(row.retry_at)/1000)*1000).toLocaleString('pl-PL',{timeZone:'Europe/Warsaw'}))) :
      (done && row.correct_count < 21 && row.attempt_no === 3 ? 'Wykorzystano 3 podejścia' : '');
    const canMail = mail && (!done || retry) && !pending && !!row.pilot === pilot;
    const entered = row.candidate_first && row.candidate_last;
    const checkout = !entered && row.source === 'stripe' && !row.started_at && row.checkout_individual_name;
    const name = entered ? row.candidate_first + ' ' + row.candidate_last : checkout;
    const person = name ? '<strong>' + mk(name) + '</strong><small>' + mk(row.candidate_email) + '</small>'
      : '<strong>' + mk(row.candidate_email) + '</strong>';
    return `<article class="ex-row">
      <div>${person}<small>${mk(date(row.created_at))} · ${row.licence_years === 1 ? '1 rok' : '3 lata'} · ${row.pilot ? 'Próba własna' : mk(sources[row.source])}${checkout ? ' · dane do potwierdzenia' : ''}</small>
        ${row.conflicts > 0 ? '<b class="ex-bad">Sprawdź dodatkową wpłatę Stripe (' + Number(row.conflicts) + ')</b>' : ''}</div>
      <div><small>Podejście ${Number(row.attempt_no || 1)} z 3</small><strong class="${done ? row.correct_count >= 21 ? 'ex-ok' : 'ex-bad' : ''}">${status}${mark}</strong>
        ${when ? '<small class="ex-review">'+when+'</small>' : ''}
        ${history ? '<small>'+history+'</small>' : ''}
        <small class="${['bounced','failed','review','suppressed'].includes(row.mail_status) ? 'ex-bad' : ''}">${delivery}</small>
        ${row.mail_error_pl ? '<small class="ex-review">' + mk(row.mail_error_pl) + '</small>' : ''}</div>
      <div class="ex-actions">
        ${own ? '<a class="button secondary" href="test-autoryzacyjny.html#pilot-' + encodeURIComponent(row.id) + '" target="_blank" rel="noopener noreferrer">' + (retry ? (row.can_retry ? 'Przejdź do poprawki' : 'Wynik i materiały') : done ? 'Zobacz wynik' : row.started_at ? 'Wróć do testu' : 'Otwórz mój test') + '</a>' : ''}
        ${canMail ? '<button type="button" class="button secondary" data-repeat="' + id + '">' + (row.mail_status ? 'Wyślij ponownie' : 'Wyślij na mój e-mail') + '</button>' : ''}
      </div></article>`;
  }
  async function load(message = '') {
    const seq = ++loadId;
    send.disabled = true;
    notice.textContent = message || 'Pobieram zaproszenia…';
    try {
      const data = await auth.examOverview(search.value);
      if (!active() || seq !== loadId) return;
      const leavingPilot = pilot && data.mode !== 'pilot';
      report = data;
      pilot = data.mode === 'pilot';
      mail = data.mail_enabled && data.worker_ready && data.mode !== 'off' && data.questions >= 30;
      el('mode').textContent = ({pilot:'Pilotaż · tylko Ty',manual:'Zaproszenia ręczne',live:'Stripe i zaproszenia ręczne',off:'Wstrzymano'})[data.mode];
      form.hidden = data.mode === 'off';
      address.readOnly = pilot;
      if (pilot) { address.value = data.owner; source.value = 'waiver'; }
      if (leavingPilot) { address.value = ''; source.value = ''; previous = null; }
      source.closest('label').hidden = pilot;
      source.required = !pilot;
      send.textContent = pilot ? 'Utwórz próbę' : 'Zaproś do egzaminu';
      const text = data.questions < 30 ? 'Bank zawiera ' + data.questions + ' z 30 wymaganych pytań.' :
        pilot ? (mail ? 'Próba jest dostępna tylko na Twoim koncie. Link i kod trafią na Twój e-mail.' :
          'Utwórz własną próbę i otwórz test poniżej. Bez wysyłki e-mail i bez płatności.') :
        data.mode === 'off' ? 'Tworzenie zaproszeń jest wyłączone.' :
        !mail ? 'Wysyłka jest niedostępna. Sprawdź kolejkę w Supabase.' :
        data.mode === 'live' ? 'Stripe zleca wysyłkę po potwierdzeniu wpłaty. Tutaj zapraszasz osoby rozliczone poza Stripe.' :
        'Wpisz adres e-mail, wybierz licencję i sposób rozliczenia. Jeśli zapraszasz bez płatności, wybierz „Bez opłaty”. Link i kod wyślemy po Twoim potwierdzeniu.';
      el('note').textContent = text;
      send.disabled = data.questions < 30 || (!pilot && !mail);
      list.innerHTML = data.items.map(render).join('') || '<p class="ex-empty">' +
        (search.value ? 'Nie znaleziono pasujących zaproszeń.' : 'Nie ma jeszcze zaproszeń.') + '</p>';
      notice.textContent = message;
    } catch {
      if (!active() || seq !== loadId) return;
      report = null;
      list.replaceChildren(); form.hidden = true;
      el('mode').textContent = 'Niedostępne';
      el('note').textContent = '';
      notice.textContent = [message, 'Nie udało się odczytać zaproszeń. Kliknij „Odśwież”.'].filter(Boolean).join(' ');
    }
  }
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    if (busy || !active() || send.disabled || !report || !form.reportValidity()) return;
    const recipient = address.value.trim().toLowerCase(), period = Number(years.value);
    const kind = pilot ? 'waiver' : source.value;
    if (mail && !window.confirm('Wysłać zaproszenie na ' + recipient + '?\n' +
        (period === 1 ? '1 rok' : '3 lata') + ' · ' + (pilot ? 'próba własna' : sources[kind]))) return;
    const fingerprint = JSON.stringify([recipient,period,kind]);
    if (previous?.key !== fingerprint) previous = { key:fingerprint, id:crypto.randomUUID() };
    busy = true;send.disabled = true;notice.textContent = 'Zapisuję…';
    try {
      const result = await auth.inviteToExam(recipient,period,kind,previous.id);
      if (!active()) return;
      previous = null;
      const messages = {pilot:'Próba gotowa. Wybierz „Otwórz mój test”.',queued:'Zaproszenie czeka w kolejce. Odśwież, aby sprawdzić wysyłkę.',
        repeat:'Zaproszenie było już zapisane.',exists:'Ten adres ma otwartą próbę lub poprawkę. Użyj istniejącego zaproszenia.',
        questions:'W banku brakuje aktywnych pytań.',mail_unavailable:'Wysyłka niedostępna. Nie utworzono zaproszenia.'};
      search.value = recipient;
      if (!pilot && result.status === 'queued') { address.value = '';source.value = ''; }
      await load(messages[result.status] || 'Sprawdź status na liście.');
    } catch {
      if (active()) await load('Nie potwierdzono zapisu. Sprawdź listę przed ponowieniem.');
    } finally { busy = false; }
  });
  find.addEventListener('submit',e=>{ e.preventDefault(); if(active() && !busy)load(); });
  search.addEventListener('search',()=>{ if(active() && !busy && !search.value)load(); });
  list.addEventListener('click',async e=>{
    const button = e.target.closest('button[data-repeat]');
    if (!active() || !button || !mail || busy || button.disabled) return;
    const item = report?.items.find(i=>i.id===button.dataset.repeat);
    if (!item || (item.finished_at && !item.retry_at) || !window.confirm('Wysłać link i kod tej samej próby na ' + item.candidate_email + '? Czas testu nie zostanie przedłużony.')) return;
    busy = true;button.disabled = true;
    try {
      const queued = await auth.resendExamInvitation(item.id);
      if (active()) await load(queued ? 'Dodano wiadomość do kolejki.' : 'Nie zlecono wysyłki. Sprawdź status próby lub odczekaj minutę.');
    } catch { if(active()) await load('Nie potwierdzono ponownej wysyłki. Sprawdź status wiadomości.'); }
    finally { busy = false; }
  });
  load();
}
