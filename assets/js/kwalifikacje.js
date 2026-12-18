'use strict';
const SKQualifications = (() => {
  const other = 'Inne';
  const empty = 'Brak wpisu';
  const kinds = window.SKAuth?.qualificationKinds || [];
  const label = entry => entry?.custom_label || entry?.kind || empty;
  const entryOf = row => row.qualification_kind
    ? {kind:row.qualification_kind, custom_label:row.qualification_kind === other ? row.qualification : null} : null;
  const fold = value => String(value || '').toLocaleLowerCase('pl-PL').replace(/ł/g,'l')
    .normalize('NFD').replace(/\p{M}/gu,'').trim().replace(/\s+/gu,' ');

  // The same accessible editor is used for one's own entry and an administrator's correction.
  function editor(box, initial, save, reload, active, onSaved) {
    let saved = initial, busy = false, stale = false;
    box.innerHTML = `<form class="sk-q-form" autocomplete="off">
      <div class="sk-q-summary"><span>Aktualny wpis</span><strong></strong></div>
      <label>Zawód lub kwalifikacja
        <select name="kind">
          <option value="">Nie podano</option>
          ${kinds.map(k=>`<option value="${mk(k)}">${mk(k)}</option>`).join('')}
        </select>
      </label>
      <label class="sk-q-custom" hidden>Inna specjalizacja
        <input type="text" name="specialty" placeholder="Np. lekarz medycyny ratunkowej" maxlength="100">
        <small>Do 100 znaków</small>
      </label>
      <div class="sk-q-preview" hidden><span>Podgląd zmiany</span><strong></strong></div>
      <div class="sk-q-actions">
        <button type="submit" class="button" disabled>Zapisz kwalifikacje</button>
        <button type="button" class="button secondary" data-reset hidden>Cofnij</button>
      </div>
      <p class="sk-q-message" role="status"></p>
      <button type="button" class="button secondary" data-reload hidden>Wczytaj aktualne dane</button>
    </form>`;
    const form = box.querySelector('form');
    const {kind,specialty} = form.elements;
    const custom = form.querySelector('.sk-q-custom');
    const summary = form.querySelector('.sk-q-summary strong');
    const preview = form.querySelector('.sk-q-preview');
    const submit = form.querySelector('[type=submit]');
    const reset = form.querySelector('[data-reset]');
    const refresh = form.querySelector('[data-reload]');
    const message = form.querySelector('[role=status]');
    const next = () => kind.value ? {
      kind:kind.value, custom_label:kind.value === other ? specialty.value.normalize('NFC').trim() : null
    } : null;
    const tell = (text, error = false) => {
      message.classList.toggle('sk-q-error',error);
      message.textContent = text;
    };
    function update() {
      const proposed = next();
      const different = saved?.kind !== proposed?.kind || saved?.custom_label !== proposed?.custom_label;
      box.closest('#sk-qualification')?.toggleAttribute('data-pending', different || busy);
      const isOther = kind.value === other;
      custom.hidden = !isOther;
      specialty.required = isOther;
      kind.disabled = busy || stale;
      specialty.disabled = !isOther || busy || stale;
      summary.textContent = label(saved);
      preview.hidden = !different;
      preview.querySelector('strong').textContent = isOther
        ? proposed.custom_label || 'Wpisz nazwę specjalizacji' : proposed?.kind || 'Usunięcie wpisu';
      reset.hidden = !different || stale;
      reset.disabled = busy;
      refresh.hidden = !stale;
      submit.disabled = busy || stale || !different;
      submit.textContent = busy ? 'Zapisywanie…' : !kind.value && saved ? 'Usuń wpis' : 'Zapisz kwalifikacje';
    }
    function restore() {
      kind.value = saved?.kind || '';
      specialty.value = saved?.custom_label || '';
      tell('');
      update();
    }
    kind.onchange = specialty.oninput = () => { tell(''); update(); };
    reset.onclick = () => { restore(); kind.focus(); };
    refresh.onclick = reload;
    form.onsubmit = async event => {
      event.preventDefault();
      if (busy || stale || submit.disabled || !active()) return;
      const value = next();
      if (value?.kind === other && (!/\p{L}/u.test(value.custom_label) ||
          /[<>\p{Cc}]/u.test(value.custom_label) || Array.from(value.custom_label).length > 100)) {
        tell('Wpisz nazwę zawierającą litery, bez znaków < i >. Maksymalnie 100 znaków.',true);
        specialty.focus();
        return;
      }
      busy = true;
      update();
      tell('');
      try {
        const result = await save(saved,value);
        if (!active()) return;
        if (result.status === 'stale') {
          stale = true;
          tell('Dane zmieniły się od otwarcia profilu. Wczytaj aktualny wpis przed kolejną zmianą.',true);
        } else if (result.status === 'invalid') {
          tell('Sprawdź nazwę specjalizacji i spróbuj ponownie.',true);
        } else {
          if (result.status !== 'saved' || result.kind !== (value?.kind ?? null) ||
              result.custom_label !== (value?.custom_label ?? null)) throw new Error('Unconfirmed change');
          saved = value;
          restore();
          tell(saved ? 'Zapisano kwalifikacje.' : 'Usunięto wpis.');
          onSaved?.(saved);
        }
      } catch {
        if (active()) tell('Nie udało się potwierdzić zapisu. Sprawdź połączenie i spróbuj ponownie.',true);
      } finally {
        busy = false;
        if (active()) update();
      }
    };
    restore();
    return () => busy;
  }

  async function profile(box, id) {
    const auth = window.SKAuth;
    box.dataset.owner = id;
    const active = () => box.isConnected && current === 'profile' && auth.getState().mode === 'active' &&
      auth.getState().profile?.instructor_id === id;
    box.innerHTML = `<h2>Kwalifikacje zawodowe</h2>
      <p>Wpis jest dobrowolny i widoczny tylko dla Ciebie oraz Centrali SKS. Nie pojawia się na legitymacji ani po zeskanowaniu kodu QR.</p>
      <div class="sk-q-editor"><p role="status">Wczytywanie danych…</p></div>`;
    const host = box.querySelector('.sk-q-editor');
    const reload = () => profile(box,id);
    try {
      const entry = await auth.myQualification();
      if (active()) editor(host,entry,auth.saveMyQualification,reload,active);
    } catch {
      if (!active()) return;
      host.innerHTML = '<p role="alert">Nie udało się pobrać kwalifikacji.</p><button class="button secondary" type="button">Spróbuj ponownie</button>';
      host.querySelector('button').onclick = reload;
    }
  }

  function filter(body, search) {
    const category = document.getElementById('sk-q-filter').value;
    const words = fold(search).split(' ');
    let visible = 0;
    for (const tr of body.rows) {
      tr.hidden = (!!category && category !== tr.dataset.kind) ||
        !words.every(word => tr.dataset.search.includes(word));
      if (!tr.hidden) visible++;
    }
    document.getElementById('sk-q-count').textContent = `Wyniki ${visible} z ${body.rows.length}`;
    document.getElementById('sk-q-empty').hidden = visible !== 0;
    document.getElementById('sk-q-clear').disabled = !category && !search.trim();
  }

  function registry(rows, version) {
    const root = document.getElementById('sk-registry');
    const body = root.querySelector('#sk-central-list');
    const auth = window.SKAuth;
    const active = () => root.isConnected && current === 'central' &&
      centralDrawVersion === version && auth.getState().isAdmin === true;
    if (!body || !rows.length || !active()) return;
    if (!kinds.length || !rows.every(row=>Object.hasOwn(row,'qualification_kind'))) {
      root.querySelector('#sk-registry-notice').textContent = 'Kwalifikacje są chwilowo niedostępne. Odśwież listę.';
      return;
    }
    const search = root.querySelector('#sk-central-search');
    search.placeholder = 'Nazwisko lub specjalizacja';
    root.querySelector('.sk-central-heading p').textContent =
      'Wybierz „Podgląd” pod nazwiskiem, aby sprawdzić lub zmienić kwalifikacje. Możesz też wyszukać osobę po numerze SKS-I lub adresie e-mail.';
    const tools = search.closest('.sk-central-search');
    tools.classList.add('sk-q-tools');
    tools.insertAdjacentHTML('beforeend',`<label for="sk-q-filter">Kwalifikacje</label>
      <select id="sk-q-filter"></select>
      <button class="button secondary" type="button" id="sk-q-clear" disabled>Wyczyść filtry</button>`);
    tools.insertAdjacentHTML('afterend',`<div class="sk-q-results">
      <span role="status" id="sk-q-count"></span>
      <span>Zaznacz „Porównaj” przy wybranych osobach. Zmiana filtra zachowa wybór.</span></div>`);
    const select = root.querySelector('#sk-q-filter');
    const apply = () => filter(body,search.value);
    select.onchange = apply;
    root.querySelector('#sk-q-clear').onclick = () => {
      select.value = search.value = '';
      apply();
      search.focus();
    };
    root.querySelector('.sk-table-scroll').insertAdjacentHTML('beforebegin',`
      <section id="sk-q-compare" hidden aria-labelledby="sk-q-title"></section>
      <p id="sk-q-empty" hidden>Nie ma osób spełniających te warunki.</p>
      <dialog id="sk-q-dialog" aria-labelledby="sk-q-person"></dialog>`);
    const compare = root.querySelector('#sk-q-compare');
    const dialog = root.querySelector('#sk-q-dialog');
    const chosen = new Set();
    function counts() {
      const currentValue = select.value;
      const groups = new Map(kinds.map(kind=>[kind,0]));
      groups.set('empty',0);
      for (const row of rows) {
        const key = row.qualification_kind || 'empty';
        groups.set(key,(groups.get(key) || 0) + 1);
      }
      select.replaceChildren(new Option(`Wszystkie (${rows.length})`,''));
      groups.forEach((n,key)=>select.add(new Option(`${key==='empty'?empty:key} (${n})`,key)));
      select.value = currentValue;
    }
    const name = row => row.display_name || row.instructor_id;
    const expiry = row => row.valid_until ? mk(dateFormat(row.valid_until)) : '—';
    function populate(i) {
      const tr = body.rows[i], row = rows[i];
      const entry = entryOf(row);
      tr.dataset.kind = entry?.kind || 'empty';
      tr.dataset.search = fold([row.display_name,row.instructor_id,row.email,row.contact,
        entry?.kind,label(entry),tr.cells[3].querySelector('.tag')?.textContent,row.valid_until].join(' '));
      tr.cells[1].innerHTML = `<strong>${mk(name(row))}</strong>
        <span class="sk-q-label${entry?'':' is-empty'}">${mk(label(entry))}</span>
        <div class="sk-q-row-actions">
          <button type="button" class="sk-q-link" data-view="${i}" aria-label="Podgląd kwalifikacji — ${mk(name(row))}">Podgląd</button>
          <label><input type="checkbox" data-compare="${i}" ${chosen.has(i)?'checked':''}
            aria-label="Porównaj — ${mk(name(row))}">Porównaj</label>
        </div>`;
    }
    function comparison() {
      compare.hidden = !chosen.size;
      if (!chosen.size) { compare.replaceChildren(); return; }
      compare.innerHTML = `<div class="sk-q-head"><h3 id="sk-q-title">Porównanie (${chosen.size})</h3>
        <button class="sk-q-link" type="button" data-uncheck>Odznacz wszystkich</button></div>
        <div class="sk-q-grid">${Array.from(chosen,i=>{
          const row = rows[i];
          return `<article><small>${mk(row.instructor_id)}</small>
            <h4>${mk(name(row))}</h4>
            <div class="sk-q-label">${mk(label(entryOf(row)))}</div>
            <div>${centralStateLabel(row.status)} <span>Ważność do ${expiry(row)}</span></div>
            <div class="sk-q-head"><button type="button" class="sk-q-link" data-view="${i}">Podgląd i zmiana</button>
            <button type="button" class="sk-q-link" data-remove="${i}" aria-label="Odznacz — ${mk(name(row))}">Odznacz</button></div>
          </article>`;
        }).join('')}</div>`;
    }
    function open(i) {
      const row = rows[i];
      if (!row || dialog.open || !active()) return;
      dialog.innerHTML = `<div class="sk-q-head"><small>${mk(row.instructor_id)}</small>
        <button class="sk-q-link" type="button" data-q-close>Zamknij</button></div>
        <h2 id="sk-q-person">${mk(name(row))}</h2>
        <p>${mk(row.contact || row.email)}<br>${centralStateLabel(row.status)} &nbsp;Ważność do ${expiry(row)}</p>
        <h3>Kwalifikacje zawodowe</h3>
        <p>Zmianę zobaczy także instruktor w swoim profilu. Wpis nie wpływa na licencję ani na legitymację.</p>
        <div class="sk-q-editor"></div>`;
      const valid = () => active() && dialog.open;
      const busy = editor(dialog.querySelector('.sk-q-editor'),entryOf(row),
        (previous,next)=>auth.setInstructorQualification(row,previous,next),
        ()=>drawCentral(auth.getState(),{edit:true,text:'Wczytano aktualny rejestr.',search:row.instructor_id}),
        valid, saved => {
          row.qualification_kind = saved?.kind ?? null;
          row.qualification = saved ? label(saved) : null;
          populate(i);
          counts();
          apply();
          comparison();
        });
      dialog.querySelector('[data-q-close]').onclick = () => { if (!busy()) dialog.close(); };
      dialog.oncancel = event => { if (busy()) event.preventDefault(); };
      dialog.showModal();
    }
    dialog.onclose = () => dialog.replaceChildren();
    body.addEventListener('change',e=>{
      const check = e.target.closest('[data-compare]');
      if (!check || !active()) return;
      const i = Number(check.dataset.compare);
      if (check.checked) chosen.add(i); else chosen.delete(i);
      comparison();
    });
    root.addEventListener('click',event=>{
      const button = event.target.closest('button');
      if (!button || !active()) return;
      const {view,remove,uncheck} = button.dataset;
      if (view != null) return open(Number(view));
      if (remove == null && uncheck == null) return;
      for (const i of chosen) {
        if (uncheck == null && i !== Number(remove)) continue;
        chosen.delete(i);
        body.rows[i].querySelector('[data-compare]').checked = false;
      }
      comparison();
    });
    rows.forEach((_,i)=>populate(i));
    counts();
    apply();
  }
  return Object.freeze({profile,registry,filter});
})();
