'use strict';
// Entry is inside the admin-only view. Permissions and decisions are checked again by the database.
function drawInstructorDesk(version, desk, feedback) {
  const box = document.getElementById('sk-instructor-desk');
  const registry = document.getElementById('sk-registry');
  const auth = window.SKAuth;
  const active = () => box.isConnected && current === 'central' &&
    centralDrawVersion === version && auth.getState().isAdmin === true;
  if (!active()) return;
  const pilot = desk.mode === 'pilot';
  const periods = {1:'1 rok',3:'3 lata'};
  const sources = {stripe:'Stripe · opłacono',transfer:'Przelew',cash:'Gotówka',waiver:'Bez opłaty'};
  const messages = {
    conflict:'Sprawdź dodatkową wpłatę przed zatwierdzeniem.',
    locked:'Autoryzacja jest wstrzymana. Odśwież listę.',
    stale:'Dane zmieniły się w innej karcie. Odśwież listę i sprawdź je ponownie.',
    mismatch:'Adres nie pasuje do egzaminu albo należy do administratora.',
    already:'Ten egzamin został już rozliczony. Odśwież listę.',
    busy:'Trwa zatwierdzanie. Odśwież listę za chwilę.',
    ineligible:'Brak zaliczonego egzaminu kandydata.',
    retry:'Nie potwierdzono aktywacji. Odśwież listę i sprawdź konto przed ponowieniem.',
    verify:'Nie udało się potwierdzić wyniku operacji. Odśwież listę przed kolejną próbą.'
  };
  const clean = value => String(value || '').normalize('NFC').trim().replace(/\s+/gu,' ');
  const getNames = profile => {
    const [first, ...last] = clean(profile?.display_name).split(' ');
    return [profile?.first || first, profile?.last || last.join(' ')];
  };
  let busy = false;
  const summary = desk.cases.filter(c => c.state !== 'declined').length;
  box.innerHTML = `
    <div class="id-head"><div><div class="id-label">Autoryzacja instruktorów</div>
      <h2>Zdane egzaminy <span class="id-count">${summary} do decyzji</span></h2></div>
      <div class="id-buttons">
        <button type="button" class="button secondary" data-go="registry">Rejestr instruktorów ↓</button>
        <button type="button" class="button secondary" data-go="reload">Odśwież listę</button>
      </div>
    </div>
    <p role="status" id="id-notice"></p>
    ${pilot ? '<div class="id-pilot"><p><b>Pilotaż · tylko Ty</b><br>Tu pojawią się osoby, które zdały egzamin. Próby własne pozostają w historii egzaminów.</p><button class="button secondary" type="button" data-go="preview">Podgląd formularza</button></div>' :
      !desk.enabled ? '<p>Autoryzacja jest wstrzymana. Zaproszenia do portalu są wyłączone.</p>' : ''}
    ${desk.cases.length ? '<label class="id-filter">Wyszukaj zdany egzamin<input type="search" placeholder="E-mail z egzaminu" maxlength="254" autocomplete="off"></label>' : ''}
    <div id="id-queue"></div>
    <dialog aria-labelledby="id-title" id="id-dialog"></dialog>`;
  const queue = box.querySelector('#id-queue');
  const dialog = box.querySelector('dialog');
  const filter = box.querySelector('input[type="search"]');
  const again = (text, edit = false, search = '') => {
    if (active()) drawCentral(auth.getState(), {text,edit,search});
  };
  if (feedback) {
    const anchor = feedback.edit ? registry : box;
    const target = feedback.edit ? registry.querySelector('#sk-registry-notice') : box.querySelector('#id-notice');
    target.textContent = feedback.text;
    const search = registry.querySelector('input');
    if (feedback.edit && search && feedback.search) {
      search.value = feedback.search;
      filterCentralInstructors(feedback.search);
    }
    anchor.scrollIntoView({block:'start'});
  }
  if (typeof SKCredential !== 'undefined') {
    SKCredential.register(registry,desk,active,(text,search)=>again(text,true,search));
  }
  function reason(c) {
    if (c.account && desk.profiles.some(p=>p.instructor_id===c.account && ['suspended','revoked'].includes(p.status))) {
      return 'Zablokowano uprawnienia. Sprawdź status w rejestrze instruktorów.';
    }
    if (c.state === 'sending') return messages.busy;
    if (c.protected) return 'Konto administratora jest chronione.';
    if (c.conflict) return messages.conflict;
    return '';
  }
  function renderCases() {
    const q = filter?.value.trim().toLowerCase() || '';
    const lists = [[],[]];
    desk.cases.forEach((c,i) => {
      if (!c.email.toLowerCase().includes(q)) return;
      const declined = c.state === 'declined';
      const note = reason(c) || (c.state === 'retry' ? 'Poprzednia aktywacja wymaga sprawdzenia.' : '');
      const disable = !desk.enabled || !!reason(c);
      lists[Number(declined)].push(`<article class="id-case">
        <div><strong>${mk(c.email)}</strong><small>${mk(centralDate(c.finished_at))} · podejście ${mk(c.attempt_no)}</small>
        ${note ? '<small class="id-warning">'+mk(note)+'</small>' : ''}</div>
        <div><strong class="id-grade">Zaliczony · ${mk(c.score)}/30</strong>
          <small>${mk(sources[c.source])} · ${mk(periods[c.years])}</small></div>
        <div class="id-buttons">${declined ?
          '<button class="button secondary" type="button" data-restore="'+i+'">Przywróć</button>' :
          '<button class="button" type="button" data-open="'+i+'" '+(disable ? 'disabled' : '')+'>Rozpatrz</button>'+
          '<button class="id-link" type="button" data-decline="'+i+'" '+(c.state === 'sending' ? 'disabled' : '')+'>Odrzuć</button>'}</div>
      </article>`);
    });
    queue.innerHTML = lists[0].join('') +
      (!lists[0].length && !pilot && desk.mode !== 'off' ?
        '<p>'+(q ? 'Brak oczekujących osób dla tego adresu.' : 'Nie ma zdanych egzaminów oczekujących na decyzję.')+'</p>' : '') +
      (lists[1].length ? '<details><summary>Odrzucone ('+lists[1].length+')</summary>'+lists[1].join('')+'</details>' : '');
  }
  filter?.addEventListener('input',renderCases);
  renderCases();
  const close = () => { if (!busy) dialog.close(); };
  dialog.addEventListener('cancel',e => { if (busy) e.preventDefault(); });
  dialog.addEventListener('close',() => dialog.replaceChildren());
  function openForm(kind, row) {
    if (!active() || busy || dialog.open) return;
    const edit = kind === 'edit', preview = kind === 'preview';
    if (!edit && !preview && (!desk.enabled || reason(row) || row.state === 'declined')) return;
    const profile = edit ? row : desk.profiles.find(p => p.instructor_id === row.account);
    const [first,last] = getNames(profile);
    const renew = !!row.confirmed;
    const action = preview ? 'Sprawdź podgląd' : edit ? 'Zapisz zmiany' :
      renew ? 'Zatwierdź dostęp' : 'Zatwierdź i wyślij zaproszenie';
    dialog.innerHTML = `<form autocomplete="off">
      <div class="id-label">${edit ? mk(row.instructor_id) : preview ? 'Podgląd · dane przykładowe' : 'Egzamin zaliczony'}</div>
      <h2 id="id-title">${edit ? 'Edytuj dane instruktora' : 'Autoryzacja instruktora'}</h2>
      ${!edit ? '<p class="id-facts">'+mk(row.score)+'/30 · '+mk(periods[row.years])+' · '+mk(sources[row.source])+'</p>' : ''}
      <label>${edit ? 'E-mail do logowania' : 'E-mail z egzaminu'}<input type="email" name="login" readonly value="${mk(row.email)}"></label>
      <div class="id-names">
        <label>Imię<input name="first" required maxlength="80" autocomplete="off" value="${mk(row.draft_first || first)}"></label>
        <label>Nazwisko<input name="last" required maxlength="80" autocomplete="off" value="${mk(row.draft_last || last)}"></label>
      </div>
      ${edit ? '<label>E-mail kontaktowy (opcjonalnie)<input type="email" maxlength="254" name="contact" placeholder="Domyślnie taki jak do logowania" value="'+mk(row.contact)+'"></label>' : ''}
      <p class="id-help">${edit ?
        'Imię i nazwisko pojawią się na legitymacji. Zmiana kontaktu zachowa login, numer i ważność licencji.' :
        preview ? 'Możesz sprawdzić formularz. Podgląd nie zapisuje danych, nie nadaje uprawnień i nie wysyła wiadomości.' :
        renew ? 'Ten adres ma już konto '+mk(row.account)+'. Zachowamy numer i dodamy okres licencji od dziś lub od końca ważnej licencji. Nie wyślemy kolejnego zaproszenia.' :
        'Zaproszenie do portalu trafi na adres z egzaminu. Licencja będzie ważna od zatwierdzenia.'}</p>
      ${edit || preview ? '' : '<label class="id-consent"><input type="checkbox" required>Potwierdzam tożsamość i kwalifikacje tej osoby oraz rozliczenie.</label>'}
      <p class="id-feedback" role="status"></p>
      <div class="id-buttons"><button type="button" class="button secondary" data-close>Anuluj</button>
        <button class="button" type="submit">${action}</button></div></form>`;
    const form = dialog.querySelector('form');
    const info = form.querySelector('.id-feedback');
    form.querySelector('[data-close]').onclick = close;
    form.onsubmit = async ev => {
      ev.preventDefault();
      if (busy || !active() || !form.reportValidity()) return;
      const given = clean(form.elements.first.value), family = clean(form.elements.last.value);
      const contact = (form.elements.contact?.value || '').trim().toLowerCase();
      if (![given,family].every(v => /\p{L}/u.test(v) && !/[<>@/\\0-9\p{Cc}]/u.test(v)) ||
          (given+' '+family).length > 160) {
        info.textContent = 'Sprawdź imię i nazwisko. Wpisz oba pola bez cyfr i znaków specjalnych.';
        return;
      }
      if (preview) {
        info.textContent = 'Dane na legitymacji · '+given+' '+family+'. Bez zapisu i wysyłki.';
        return;
      }
      if (!edit && !window.confirm(action+'?\n'+given+' '+family+'\n'+row.email+' · '+periods[row.years])) return;
      busy = true;
      for (const control of form.elements) control.disabled = true;
      info.textContent = edit ? 'Zapisywanie…' : 'Trwa zatwierdzanie…';
      try {
        const reply = edit ? await auth.correctInstructor(row,given,family,contact) :
          await auth.instructorActivation(row,given,family);
        if (!active()) return;
        if (edit && reply.status === 'saved') {
          again('Zapisano dane · '+given+' '+family+' · '+row.instructor_id,true,
            registry.querySelector('input')?.value ? row.instructor_id : '');
        } else if (!edit && reply.status === 'approved') {
          again((reply.invited ? 'Zlecono wysyłkę zaproszenia. ' : 'Zatwierdzono dostęp. ')+
            reply.id+' · licencja do '+dateFormat(reply.until)+'.');
        } else info.textContent = messages[reply.status] || messages.verify;
      } catch { info.textContent = messages.verify; }
      finally {
        busy = false;
        for (const control of form.elements) control.disabled = false;
      }
    };
    dialog.showModal();
    form.elements.first.focus();
  }
  registry.addEventListener('click',e => {
    const button = e.target.closest('[data-edit]');
    if (button && active()) openForm('edit',desk.profiles[Number(button.dataset.edit)]);
  });
  box.addEventListener('click',async e => {
    const button = e.target.closest('button');
    if (!button || !active() || busy || dialog.open) return;
    const data = button.dataset;
    if (data.go === 'registry') { registry.focus(); registry.scrollIntoView({block:'start'}); return; }
    if (data.go === 'reload') return again('Odświeżono listę.');
    if (data.go === 'preview' && pilot) return openForm('preview',{email:'kandydat@example.test',score:26,years:1,source:'stripe'});
    if (data.open != null) return openForm('approve',desk.cases[Number(data.open)]);
    const restore = data.restore != null;
    if (!restore && data.decline == null) return;
    const row = desk.cases[Number(data.restore ?? data.decline)];
    if (!window.confirm((restore ? 'Przywrócić do rozpatrzenia?\n' : 'Odrzucić autoryzację i zachować wynik egzaminu?\n')+row.email)) return;
    busy = true;
    button.disabled = true;
    try {
      const result = await auth.setInstructorReview(row,restore ? 'restore' : 'decline');
      if (result.status === 'saved') again(restore ? 'Przywrócono do rozpatrzenia.' : 'Odrzucono. Wynik egzaminu zachowano.');
      else box.querySelector('#id-notice').textContent = messages[result.status] || messages.verify;
    } catch { box.querySelector('#id-notice').textContent = messages.verify; }
    finally { busy = false; button.disabled = false; }
  });
  // Non-mutating connection check. A preview never calls the activation endpoint with a candidate.
  auth.instructorActivation(null).then(result => {
    if (result.status !== 'ready') throw new Error('unavailable');
    if (active() && pilot) {
      const connection = document.createElement('span');
      connection.className = 'id-ready';
      connection.textContent = 'Połączono z usługą zaproszeń';
      box.querySelector('.id-pilot p').append(connection);
    }
  }).catch(() => {
    if (!active()) return;
    desk.enabled = false;
    const warning = document.createElement('p');
    warning.className = 'id-warning';
    warning.textContent = 'Nie potwierdzono połączenia z usługą zaproszeń. Odśwież listę przed autoryzacją. Edycja danych jest dostępna.';
    box.querySelector('.id-head').after(warning);
    renderCases();
  });
}
