'use strict';

// Publiczna strona i portal korzystają z rzeczywistej sesji Supabase.
// Moduły szkoleń i certyfikatów są udostępniane dopiero po podłączeniu rejestrów.
const tabs = [
  ['Pulpit', '▦', 'home'],
  ['Moje szkolenia', '▤', 'courses'],
  ['Dodaj szkolenie', '＋', 'addCourse'],
  ['Materiały', '▥', 'materials'],
  ['Mój profil i ID', '♙', 'profile'],
  ['Sprawdź instruktora', '◇', 'verify'],
  ['Centrala SKS', '♜', 'central']
];
const guestCards = [
  {name:'profile', icon:'♙', title:'Mój profil i ID', detail:'Numer instruktora i ważność autoryzacji.'},
  {name:'courses', icon:'▤', title:'Moje szkolenia', detail:'Ewidencja prowadzonych szkoleń.'},
  {name:'addCourse', icon:'＋', title:'Dodaj szkolenie', detail:'Rejestrowanie terminów i uczestników.'},
  {name:'materials', icon:'▥', title:'Materiały', detail:'Dokumenty i zasoby instruktorskie.'},
  {name:'centres', icon:'⌂', title:'Ośrodki szkoleniowe', detail:'Informacje dla ośrodków współpracujących.'}
];
let current = 'home';
const mk = text => String(text ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dateFormat = date => new Date(date + 'T12:00:00').toLocaleDateString('pl-PL', {day:'2-digit', month:'2-digit', year:'numeric'});
const getAuthState = () => window.SKAuth ? window.SKAuth.getState() : {mode:'guest', email:'', profile:null};
const isSignedIn = state => state.mode === 'active' || state.mode === 'blocked';
let centralDrawVersion = 0;
let materialsDrawVersion = 0;
let coursesDrawVersion = 0;
let skCourseSaving = false;
let skCourseDraft = {training_date:'',location_name:'',participant_count:'',notes:''};
let skCourseRows = [];
let skCourseEditingId = null;
let skCourseMutationBusy = false;

function nav() {
  const state = getAuthState();
  document.getElementById('nav').innerHTML = tabs.filter(tab => ['home','courses','addCourse','materials','profile'].includes(tab[2])).map(tab => {
    const locked = !isSignedIn(state);
    return '<button type="button" class="nav-item ' + (current === tab[2] ? 'active ' : '') +
      (locked ? 'nav-guest' : '') + '" onclick="go(\'' + tab[2] + '\')">' +
      '<span class="nav-icon">' + tab[1] + '</span><span class="nav-label">' + tab[0] + '</span>' +
      (locked ? '<span class="nav-lock" aria-label="Wymaga zalogowania">🔒</span>' : '') + '</button>';
  }).join('') +
  (isSignedIn(state) && state.isAdmin === true ?
    '<div class="sk-central-nav-label">ZARZĄDZANIE SYSTEMEM</div>' +
    '<button type="button" class="nav-item sk-central-link ' + (current === 'central' ? 'active' : '') +
    '" onclick="go(\'central\')"><span class="nav-icon">♜</span><span class="nav-label">Centrala SKS</span></button>' : '') +
  '<button type="button" class="nav-verify-link" ' + (current === 'verify' ? 'aria-current="page" ' : '') +
    'onclick="go(\'verify\')"><span aria-hidden="true">◇</span> Sprawdź instruktora</button>';
}

function updatePortalChrome() {
  const state = getAuthState();
  const signed = isSignedIn(state);
  const status = document.getElementById('portal-status');
  const controls = document.getElementById('portal-controls');
  status.className = 'pill' + (state.mode === 'active' ? '' : ' visitor');
  status.textContent = signed && state.isAdmin === true ? 'Centrala SKS · administrator' :
    state.mode === 'active' ? 'Instruktor · aktywny' :
    state.mode === 'blocked' ? 'Autoryzacja nieaktywna' : 'Niezalogowany';
  controls.innerHTML = signed ?
    '<button class="ghost-demo" onclick="logoutAccount()">Wyloguj się</button>' :
    '<a class="ghost-demo" href="konto.html">Zaloguj się</a>';
}

function head(title, subtitle, action = '') {
  return '<div class="page-head"><div><div class="eyebrow">STOP KRWOTOKOM SYSTEM</div><h1>' +
    mk(title) + '</h1>' + (subtitle ? '<p>' + mk(subtitle) + '</p>' : '') + '</div>' + action + '</div>';
}

function guestTeaser(item) {
  const action = item.name === 'centres' ? 'openCentresWindow()' : 'go(\'' + item.name + '\')';
  return '<button type="button" class="lock-card" onclick="' + action + '">' +
    '<span class="lock-icon">' + item.icon + '</span><b>' + mk(item.title) + '</b>' +
    '<small>' + mk(item.detail) + '</small></button>';
}

function drawGuest() {
  const v = document.getElementById('view');
  if (current === 'central') {
    v.innerHTML = head('Centrala SKS', 'Panel administratora systemu.') +
      '<section class="card" style="max-width:760px"><h2>Dostęp administratora</h2>' +
      '<p>Ten moduł jest dostępny wyłącznie dla konta z nadanymi uprawnieniami Centrali SKS.</p>' +
      '<p style="margin-top:18px"><a href="konto.html" class="button">Zaloguj się</a></p></section>';
    return;
  }
  if (current === 'home') {
    v.innerHTML = head('Portal instruktora', 'Indywidualne konto, numer SKS-I i status autoryzacji.',
      '<a class="button" href="konto.html">Zaloguj się</a>') +
      '<div class="lock-grid">' + guestCards.map(guestTeaser).join('') + '</div>';
    return;
  }
  const item = guestCards.find(card => card.name === current);
  if (!item) return go('home', false);
  v.innerHTML = head(item.title, item.detail) +
    '<section class="card" style="max-width:750px"><h2>Dostęp dla instruktorów</h2>' +
    '<p>Do korzystania z portalu potrzebne jest konto aktywowane przez organizatora STOP KRWOTOKOM SYSTEM.</p>' +
    '<div class="inline-actions" style="margin-top:20px">' +
    '<a class="button" href="konto.html">Zaloguj się</a>' +
    '<button class="button secondary" type="button" onclick="showContact()">Zapytaj o dostęp</button></div></section>';
}


function centralStateLabel(status) {
  switch (status) {
    case 'active': return '<span class="tag green">Aktywny</span>';
    case 'expired': return '<span class="tag gold">Wygasła</span>';
    case 'suspended': return '<span class="tag gold">Zawieszony</span>';
    case 'revoked': return '<span class="tag sk-revoked">Cofnięto uprawnienia</span>';
    case 'pending': return '<span class="tag gold">Brak daty</span>';
    default: return '<span class="tag">Nieaktywny</span>';
  }
}

function centralDate(value) {
  if (!value) return '—';
  try { return new Date(value).toLocaleDateString('pl-PL', {day:'2-digit',month:'2-digit',year:'numeric'}); }
  catch (_) { return '—'; }
}

function filterCentralInstructors(search) {
  const body = document.getElementById('sk-central-list');
  if (!body) return;
  if (document.getElementById('sk-q-filter')) return SKQualifications.filter(body, search);
  const q = String(search || '').trim().toLocaleLowerCase('pl-PL');
  body.querySelectorAll('tr').forEach(row => {
    row.hidden = q !== '' && !row.textContent.toLocaleLowerCase('pl-PL').includes(q);
  });
}

function renderCentralInstructors(rows, editable = false) {
  const total = rows.length;
  const active = rows.filter(row => row.status === 'active').length;
  const expired = rows.filter(row => row.status === 'expired').length;
  const other = total - active - expired;
  const credentials = rows.some(row=>Object.hasOwn(row,'code'));
  const stat = (title, count) => '<div class="card sk-master-stat"><p>' + title +
    '</p><strong>' + count + '</strong></div>';
  const stats = '<div class="sk-master-stats">' +
    stat('Wszyscy instruktorzy', total) + stat('Aktywne autoryzacje', active) +
    stat('Wymagają uwagi', other) + stat('Wygasłe', expired) + '</div>';

  const items = rows.map((row, index) =>
    '<tr><td><b>' + mk(row.instructor_id) + '</b>' +
    (editable ? '<button class="sk-edit-profile" type="button" data-edit="' + index +
      '" aria-label="Edytuj dane ' + mk(row.display_name || row.instructor_id) + '">Edytuj dane</button>' : '') + '</td>' +
    '<td class="sk-registry-name">' + mk(row.display_name || 'Nieuzupełnione') + '</td>' +
    '<td>' + mk(row.email || '—') + (row.contact && row.contact !== row.email ?
      '<small class="sk-contact">Kontakt · ' + mk(row.contact) + '</small>' : '') + '</td>' +
    '<td>' + centralStateLabel(row.status) +
      (editable && typeof SKCredential !== 'undefined' && SKCredential.valid(row.code) ?
        '<button type="button" class="sk-edit-profile sk-cred-trigger" data-credential="' + index +
        '" aria-label="Pokaż QR i status ' + mk(row.display_name) + '">Pokaż QR i status</button>' : '') + '</td>' +
    '<td>' + (row.valid_until ? mk(dateFormat(row.valid_until)) : '—') + '</td>' +
    '<td>' + centralDate(row.created_at) + '</td></tr>'
  ).join('');

  return stats +
    '<section id="sk-instructor-desk" class="card sk-central-register" aria-label="Autoryzacja instruktorów"></section>' +
    '<section id="sk-central-exam" class="card sk-central-register" aria-label="Zaproszenia do egzaminu"></section>' +
    '<section id="sk-registry" class="card sk-central-register" tabindex="-1">' +
    '<div class="sk-central-heading"><div><h2>Rejestr instruktorów</h2>' +
    '<p>' + (editable ? (credentials ? 'Przy numerze poprawisz dane instruktora. Przy wydanej legitymacji wybierz „Pokaż QR i status”, aby sprawdzić kod i zarządzać uprawnieniami.' : 'Wybierz „Edytuj dane” przy numerze instruktora, aby poprawić dane na legitymacji lub adres kontaktowy.') :
      'Podgląd rejestru. Edycja jest chwilowo niedostępna.') + '</p></div></div>' +
    '<div id="sk-registry-notice" role="status"></div>' +
    (total ?
      '<div class="sk-central-search"><label for="sk-central-search">Wyszukaj instruktora</label>' +
      '<input type="search" id="sk-central-search" placeholder="Numer, nazwisko lub e-mail" oninput="filterCentralInstructors(this.value)"></div>' +
      '<div class="sk-table-scroll"><table class="table"><thead><tr>' +
      '<th>Numer SKS-I</th><th>Imię i nazwisko</th><th>E-mail</th><th>Status</th><th>Ważna do</th><th>Rejestracja</th>' +
      '</tr></thead><tbody id="sk-central-list">' + items + '</tbody></table></div>' :
      '<p class="sk-master-empty">Nie ma jeszcze zarejestrowanych instruktorów.</p>') +
    '</section>' +
    '<div id="sk-central-course-slot"><section class="card sk-course-register"><p>Ładowanie rejestru szkoleń…</p></section></div>' +
    '<div class="sk-central-future"><section class="card"><h2>Ośrodki</h2>' +
    '<p>W kolejnym etapie dołączymy profile i licencje ośrodków szkoleniowych.</p></section>' +
    '<section class="card"><h2>Certyfikaty</h2>' +
    '<p>Centralny rejestr i kontrolę dokumentów podłączymy do rzeczywistej bazy kursów.</p></section></div>';
}

async function drawCentral(state, feedback) {
  const v = document.getElementById('view');
  const version = ++centralDrawVersion;
  v.innerHTML = head('Centrala SKS', 'Zarządzanie ogólnopolskim systemem instruktorów.') +
    '<section class="card"><p>Ładowanie rejestru instruktorów…</p></section>';

  try {
    const desk = typeof drawInstructorDesk === 'function' && window.SKAuth.instructorDesk ?
      await window.SKAuth.instructorDesk().catch(() => null) : null;
    const instructors = desk ? desk.profiles : await window.SKAuth.listCentralInstructors();
    if (version !== centralDrawVersion || current !== 'central' || window.SKAuth.getState().isAdmin !== true) return;
    v.innerHTML = head('Centrala SKS', 'Zarządzanie ogólnopolskim systemem instruktorów.') +
      renderCentralInstructors(instructors, !!desk);
    if (desk) {
      if (typeof SKQualifications !== 'undefined') SKQualifications.registry(desk.profiles, version);
      drawInstructorDesk(version, desk, feedback);
    }
    else document.getElementById('sk-instructor-desk').textContent =
      'Nie udało się pobrać listy zdanych egzaminów. Odśwież Centralę, aby spróbować ponownie.';
    if (typeof drawCentralExamInvitations === 'function') drawCentralExamInvitations(version);
    try {
      const courses = await window.SKAuth.listCentralCourses();
      if (version !== centralDrawVersion || current !== 'central' || window.SKAuth.getState().isAdmin !== true) return;
      const slot = document.getElementById('sk-central-course-slot');
      if (slot) slot.innerHTML = renderCentralCourses(courses);
    } catch (_) {
      if (version !== centralDrawVersion || current !== 'central' || window.SKAuth.getState().isAdmin !== true) return;
      const slot = document.getElementById('sk-central-course-slot');
      if (slot) slot.innerHTML = '<section class="card sk-course-register"><h2>Rejestr szkoleń</h2>' +
        '<p>Rejestr wymaga jeszcze jednorazowej aktywacji w Supabase.</p>' +
        '<p><a href="https://github.com/karolhuzarski-maker/stop-krwotokom-system/blob/main/backend/005_training_registry.sql" target="_blank" rel="noopener noreferrer">Otwórz skrypt 005 do uruchomienia w SQL Editor ↗</a></p></section>';
    }
  } catch (_) {
    if (version !== centralDrawVersion || current !== 'central') return;
    v.innerHTML = head('Centrala SKS', 'Panel administratora systemu.') +
      '<section class="card"><h2>Brak połączenia z rejestrem</h2>' +
      '<p>Nie udało się pobrać danych. Upewnij się, że skrypt uprawnień Centrali SKS jest uruchomiony w Supabase.</p>' +
      '<button class="button secondary" type="button" onclick="go(\'central\')" style="margin-top:16px">Spróbuj ponownie</button></section>';
  }
}

/* Rejestr szkoleń — tylko 4 pola w formularzu i bez danych uczestników. */
function skCourseDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? mk(dateFormat(value)) : '—';
}
function renderCentralCourses(rows) {
  const total = rows.length;
  const people = rows.reduce((sum,row) => sum + (Number(row.participant_count) || 0), 0);
  const tableRows = rows.map(row =>
    '<tr><td><b>' + skCourseDate(row.training_date) + '</b></td>' +
    '<td>' + mk(row.location_name) + '</td>' +
    '<td>' + mk(row.display_name || 'Nieuzupełnione') +
      '<small class="sk-course-instructor-id">' + mk(row.instructor_id || '') + '</small></td>' +
    '<td class="sk-course-count">' + mk(row.participant_count) + '</td>' +
    '<td>' + (row.notes ? mk(row.notes) : '<span class="subtle">—</span>') + '</td></tr>'
  ).join('');
  return '<section class="card sk-course-register">' +
    '<div class="sk-course-register-top"><div><h2>Rejestr szkoleń</h2>' +
    '<p>Wszystkie szkolenia zgłoszone przez instruktorów SKS.</p></div>' +
    '<div class="sk-course-totals"><div><strong>' + total + '</strong><span>szkoleń</span></div>' +
    '<div><strong>' + people + '</strong><span>uczestników</span></div></div></div>' +
    (total
      ? '<div class="sk-table-scroll"><table class="table sk-course-table"><thead><tr>' +
        '<th>Data</th><th>Miejsce</th><th>Instruktor</th><th>Osoby</th><th>Uwagi</th>' +
        '</tr></thead><tbody>' + tableRows + '</tbody></table></div>'
      : '<p class="sk-master-empty">Instruktorzy nie dodali jeszcze żadnego szkolenia.</p>') +
    '</section>';
}
function rememberSKCourseDraft() {
  for (const id of ['training_date','location_name','participant_count','notes']) {
    const input = document.getElementById('sk-course-' + id);
    if (input) skCourseDraft[id] = input.value;
  }
}
function renderSKAddCourse(state) {
  if (state.mode !== 'active') {
    return '<section class="card sk-course-form-card"><h2>Autoryzacja nieaktywna</h2>' +
      '<p>Rejestrowanie szkoleń wymaga aktywnej autoryzacji instruktorskiej.</p></section>';
  }
  function formField(id,label,type,extra) {
    return '<label class="sk-course-field" for="sk-course-' + id + '">' +
      '<span>' + label + '</span>' +
      '<input id="sk-course-' + id + '" type="' + type + '" value="' + mk(skCourseDraft[id]) + '" ' +
        extra + ' oninput="rememberSKCourseDraft()"></label>';
  }
  return '<section class="card sk-course-form-card">' +
    '<p class="sk-course-form-intro">Wypełnij trzy pola i ewentualne uwagi. Szkolenie zostanie automatycznie przypisane do Twojego numeru SKS-I.</p>' +
    '<form id="sk-course-form" onsubmit="saveSKCourse(event)">' +
    '<div class="sk-course-form-grid">' +
    formField('training_date','Data szkolenia','date','required') +
    formField('location_name','Miejsce','text','required minlength="2" maxlength="140" placeholder="Np. Kraków, OSP Ochojno"') +
    formField('participant_count','Liczba osób','number','required min="1" max="1000" step="1" placeholder="Np. 12" inputmode="numeric"') +
    '</div>' +
    '<label class="sk-course-field sk-course-notes" for="sk-course-notes">' +
    '<span>Uwagi <small>(opcjonalnie)</small></span>' +
    '<textarea id="sk-course-notes" rows="3" maxlength="1000" placeholder="Np. grupa OSP, szkolenie firmowe" oninput="rememberSKCourseDraft()">' +
    mk(skCourseDraft.notes) + '</textarea></label>' +
    '<div class="sk-course-form-bottom"><button id="sk-course-save" class="button sk-course-submit" type="submit">Zapisz szkolenie</button>' +
    '<p id="sk-course-form-status" role="status" aria-live="polite"></p></div>' +
    '</form></section>';
}
async function saveSKCourse(event) {
  if (event && typeof event.preventDefault === 'function') event.preventDefault();
  if (skCourseSaving) return;
  rememberSKCourseDraft();
  const message = document.getElementById('sk-course-form-status');
  const button = document.getElementById('sk-course-save');
  if (!message || !button) return;
  skCourseSaving = true;
  button.disabled = true;
  button.textContent = 'Zapisywanie…';
  message.textContent = '';
  try {
    await window.SKAuth.addInstructorCourse(skCourseDraft);
    skCourseDraft = {training_date:'',location_name:'',participant_count:'',notes:''};
    go('courses');
  } catch (error) {
    message.textContent = error && error.message || 'Nie udało się zapisać szkolenia.';
  } finally {
    skCourseSaving = false;
    const buttonNow = document.getElementById('sk-course-save');
    if (buttonNow) { buttonNow.disabled = false; buttonNow.textContent = 'Zapisz szkolenie'; }
  }
}
function renderSKCourseEdit(row) {
  const field = (name, label, type, more) =>
    '<label class="sk-course-field" for="sk-edit-' + name + '"><span>' + label + '</span>' +
    '<input id="sk-edit-' + name + '" type="' + type + '" value="' + mk(row[name] ?? '') + '" ' + more + '></label>';
  return '<form class="sk-course-inline-edit" id="sk-course-edit-form" onsubmit="saveSKCourseEdit(event)">' +
    '<h3>Edytuj szkolenie</h3><div class="sk-course-form-grid">' +
    field('training_date','Data szkolenia','date','required') +
    field('location_name','Miejsce','text','required minlength="2" maxlength="140"') +
    field('participant_count','Liczba osób','number','required min="1" max="1000" step="1" inputmode="numeric"') +
    '</div><label class="sk-course-field sk-course-notes" for="sk-edit-notes">' +
    '<span>Uwagi <small>(opcjonalnie)</small></span>' +
    '<textarea id="sk-edit-notes" rows="2" maxlength="1000">' + mk(row.notes || '') + '</textarea></label>' +
    '<div class="sk-course-form-bottom">' +
    '<button type="submit" id="sk-course-edit-save" class="button sk-course-submit">Zapisz zmiany</button>' +
    '<button type="button" class="sk-course-action" onclick="cancelSKCourseEdit()">Anuluj</button>' +
    '<p id="sk-course-edit-status" role="status" aria-live="polite"></p>' +
    '</div></form>';
}
function renderMyCourses(rows) {
  const totalPeople = rows.reduce((sum,row) => sum + (Number(row.participant_count) || 0),0);
  const items = rows.map(row =>
    '<div class="sk-my-course-item"><div class="sk-my-course-date">' + skCourseDate(row.training_date) + '</div>' +
    '<div class="sk-my-course-place"><strong>' + mk(row.location_name) + '</strong>' +
      (row.notes ? '<p>' + mk(row.notes) + '</p>' : '') + '</div>' +
    '<div class="sk-my-course-people"><strong>' + mk(row.participant_count) + '</strong> osób</div>' +
    '<div class="sk-my-course-actions">' +
    '<button type="button" class="sk-course-action" data-id="' + mk(row.id) +
      '" onclick="beginSKCourseEdit(this.dataset.id)">Edytuj</button>' +
    '<button type="button" class="sk-course-action sk-course-delete" data-id="' + mk(row.id) +
      '" onclick="deleteSKCourse(this.dataset.id)">Usuń</button></div>' +
    (skCourseEditingId === row.id ? renderSKCourseEdit(row) : '') + '</div>'
  ).join('');
  return '<div class="sk-my-course-summary"><span><b>' + rows.length + '</b> szkoleń</span>' +
    '<span><b>' + totalPeople + '</b> uczestników łącznie</span></div>' +
    '<section class="card sk-my-course-card">' +
    (rows.length ? '<div class="sk-my-course-list">' + items + '</div>' :
      '<div class="sk-course-empty"><h2>Nie masz jeszcze zapisanych szkoleń</h2>' +
      '<p>Dodaj pierwsze szkolenie — wystarczą data, miejsce i liczba osób.</p>' +
      '<button type="button" class="button" data-tab="addCourse" onclick="go(this.dataset.tab)">Dodaj szkolenie</button></div>') +
    '</section>';
}
function rerenderSKCourseList() {
  const content = document.getElementById('sk-my-courses-content');
  if (current === 'courses' && content) content.innerHTML = renderMyCourses(skCourseRows);
}
function beginSKCourseEdit(id) {
  if (skCourseMutationBusy || window.SKAuth.getState().mode !== 'active') return;
  if (!skCourseRows.some(row => row.id === id)) return;
  skCourseEditingId = id;
  rerenderSKCourseList();
  document.getElementById('sk-course-edit-form')?.scrollIntoView({block:'nearest'});
}
function cancelSKCourseEdit() {
  if (skCourseMutationBusy) return;
  skCourseEditingId = null;
  rerenderSKCourseList();
}
async function saveSKCourseEdit(event) {
  if (event && typeof event.preventDefault === 'function') event.preventDefault();
  if (skCourseMutationBusy || !skCourseEditingId || current !== 'courses') return;
  const input = name => document.getElementById('sk-edit-' + name)?.value || '';
  const data = {
    training_date:input('training_date'), location_name:input('location_name'),
    participant_count:input('participant_count'), notes:input('notes')
  };
  const id = skCourseEditingId;
  const button = document.getElementById('sk-course-edit-save');
  const status = document.getElementById('sk-course-edit-status');
  if (!button || !status) return;
  skCourseMutationBusy = true;
  button.disabled = true;
  button.textContent = 'Zapisywanie…';
  status.textContent = '';
  try {
    await window.SKAuth.updateInstructorCourse(id,data);
    skCourseEditingId = null;
    if (current === 'courses') drawMyCourses();
  } catch (error) {
    if (current === 'courses' && document.getElementById('sk-course-edit-status'))
      document.getElementById('sk-course-edit-status').textContent =
        error && error.message || 'Nie udało się zapisać zmian.';
  } finally {
    skCourseMutationBusy = false;
    const newButton = document.getElementById('sk-course-edit-save');
    if (newButton) { newButton.disabled = false; newButton.textContent = 'Zapisz zmiany'; }
  }
}
async function deleteSKCourse(id) {
  if (skCourseMutationBusy || window.SKAuth.getState().mode !== 'active') return;
  const row = skCourseRows.find(item => item.id === id);
  if (!row || current !== 'courses') return;
  if (!window.confirm('Usunąć szkolenie: ' + row.location_name + ' (' +
      skCourseDate(row.training_date) + ')?\nTej operacji nie można cofnąć.')) return;
  skCourseMutationBusy = true;
  try {
    await window.SKAuth.deleteInstructorCourse(id);
    if (skCourseEditingId === id) skCourseEditingId = null;
    if (current === 'courses') drawMyCourses();
  } catch (error) {
    modal('Nie udało się usunąć szkolenia',
      '<p>' + mk(error && error.message || 'Spróbuj ponownie później.') + '</p>');
  } finally {
    skCourseMutationBusy = false;
  }
}
async function drawMyCourses() {
  const version = ++coursesDrawVersion;
  const view = document.getElementById('view');
  const action = '<button type="button" class="button" data-tab="addCourse" onclick="go(this.dataset.tab)">+ Dodaj szkolenie</button>';
  view.innerHTML = head('Moje szkolenia', 'Twoje szkolenia zapisane w systemie SKS.', action) +
    '<section class="card"><p>Ładowanie szkoleń…</p></section>';
  try {
    const rows = await window.SKAuth.listMyCourses();
    if (version !== coursesDrawVersion || current !== 'courses' ||
        window.SKAuth.getState().mode !== 'active') return;
    skCourseRows = rows;
    view.innerHTML = head('Moje szkolenia', 'Twoje szkolenia zapisane w systemie SKS.', action) +
      '<div id="sk-my-courses-content">' + renderMyCourses(rows) + '</div>';
  } catch (_) {
    if (version !== coursesDrawVersion || current !== 'courses') return;
    skCourseRows = [];
    view.innerHTML = head('Moje szkolenia', 'Twój rejestr prowadzonych szkoleń.') +
      '<section class="card sk-course-form-card"><h2>Rejestr jeszcze niedostępny</h2>' +
      '<p>Rejestr wymaga jednorazowej aktywacji w Supabase. Skontaktuj się z Centralą SKS.</p>' +
      (window.SKAuth.getState().isAdmin === true
        ? '<p><a href="https://github.com/karolhuzarski-maker/stop-krwotokom-system/blob/main/backend/005_training_registry.sql" target="_blank" rel="noopener noreferrer">Skrypt 005 do uruchomienia w Supabase ↗</a></p>' : '') +
      '</section>';
  }
}

const skMaterialCatalogue = [
  {names:['SK-03_Standard_szkoleniowy_SKS_0.9.pdf'], code:'SK-03', title:'Standard szkoleniowy',
    detail:'Obowiązujące założenia technik, organizacji ćwiczeń i oceny uczestnika.', version:'WERSJA ROBOCZA 0.9'}
];
function skMaterialHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[ch]);
}
function renderSKMaterials(files, isAdmin) {
  const available = new Set(files.map(file => file.name));
  const known = new Set(skMaterialCatalogue.flatMap(doc => doc.names));
  const extras = files.filter(file => !known.has(file.name)).map(file => ({
    names:[file.name], code:'SKS', title:file.name.replace(/[.][^.]+$/, '').replace(/_/g, ' '),
    detail:'Materiał instruktorski', version:''
  }));
  const cards = [...skMaterialCatalogue, ...extras].map(doc => {
    const buttons = doc.names.map(name => {
      const ext = name.split('.').pop().toUpperCase();
      const safe = skMaterialHtml(name);
      if (!available.has(name)) return '<span class="tag gold">' + ext + ': oczekuje na publikację</span>';
      const preview = ext === 'PDF' ? '<button type="button" class="button secondary sk-document-open" data-file="' + safe +
        '" onclick="openSKMaterial(this.dataset.file)">Otwórz PDF ↗</button>' : '';
      return '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">' + preview +
        '<button type="button" class="button sk-document-open" data-file="' + safe +
        '" onclick="openSKMaterial(this.dataset.file,true)">Pobierz ' + ext + ' ↓</button></div>';
    }).join('');
    return '<article class="card sk-document-card">' +
      '<div class="sk-document-code">' + skMaterialHtml(doc.code) + (doc.version ? ' <span>' + skMaterialHtml(doc.version) + '</span>' : '') + '</div>' +
      '<h2>' + skMaterialHtml(doc.title) + '</h2><p>' + skMaterialHtml(doc.detail) + '</p>' +
      '<div class="sk-document-bottom" style="flex-wrap:wrap;gap:8px;align-items:flex-start">' + buttons + '</div></article>';
  }).join('');
  const admin = isAdmin ?
    '<section class="card sk-material-admin"><h2>Publikacja materiałów — Centrala SKS</h2>' +
    '<p>Wybierz dokumenty, prezentacje, arkusze, zdjęcia, filmy, nagrania lub archiwa ZIP. Maksymalnie 15 plików jednocześnie, do 100 MB każdy, z uwzględnieniem limitu Storage w Supabase. Ponowne przesłanie tej samej nazwy zastąpi plik. Polskie znaki i spacje w nazwach zostaną uproszczone.</p>' +
    '<div class="sk-material-upload-row"><input id="sk-material-upload" type="file" multiple accept=".pdf,.pptx,.ppt,.docx,.doc,.xlsx,.xls,.odt,.odp,.ods,.txt,.csv,.jpg,.jpeg,.png,.webp,.zip,.mp4,.webm,.mp3,.wav" aria-label="Wybierz materiały szkoleniowe"/>' +
    '<button class="button" id="sk-material-upload-button" type="button" onclick="uploadSKMaterials()">Opublikuj pliki</button></div>' +
    '<p class="sk-material-upload-status" id="sk-material-upload-status" role="status" aria-live="polite"></p></section>' : '';
  return '<div class="sk-material-intro"><p>Materiały szkoleniowe dostępne dla autoryzowanych instruktorów. Pliki są przechowywane w prywatnym magazynie Supabase.</p></div>' +
    '<div class="sk-material-grid">' + cards + '</div>' + admin +
    '<p class="subtle" style="margin-top:18px">Wydanie 0.9 jest robocze; standard będzie aktualizowany po dalszym audycie.</p>';
}
async function drawMaterials(state) {
  const view = document.getElementById('view');
  const version = ++materialsDrawVersion;
  view.innerHTML = head('Materiały instruktorskie', 'Oficjalna biblioteka dokumentów STOP KRWOTOKOM SYSTEM.') +
    '<div id="sk-material-library"><section class="card"><p>Ładowanie prywatnej biblioteki…</p></section></div>';
  const library = document.getElementById('sk-material-library');
  window.dispatchEvent(new Event('sk:materials'));
  try {
    const files = await window.SKAuth.listInstructorMaterials();
    if (version !== materialsDrawVersion || !library.isConnected) return;
    const latest = window.SKAuth.getState();
    if (latest.mode !== 'active' && latest.isAdmin !== true) return;
    library.innerHTML = renderSKMaterials(files, latest.isAdmin === true);
  } catch (_) {
    if (version !== materialsDrawVersion || !library.isConnected) return;
    library.innerHTML = '<section class="card"><h2>Biblioteka jest chwilowo niedostępna</h2>' +
      '<p>Nie udało się pobrać dokumentów. Spróbuj ponownie albo skontaktuj się z organizatorem.</p>' +
      '<button type="button" class="button secondary" style="margin-top:15px" onclick="go(\'materials\')">Odśwież bibliotekę</button></section>';
  }
}
async function uploadSKMaterials() {
  const input = document.getElementById('sk-material-upload');
  const button = document.getElementById('sk-material-upload-button');
  const status = document.getElementById('sk-material-upload-status');
  if (!input || !button || !status) return;
  if (!input.files.length) { status.textContent = 'Najpierw wybierz pliki.'; return; }
  button.disabled = true;
  status.textContent = 'Trwa przesyłanie plików do prywatnej biblioteki…';
  try {
    const files = await window.SKAuth.uploadInstructorMaterials(input.files);
    status.textContent = 'Opublikowano: ' + files.length + ' plik(i).';
    go('materials', false);
  } catch (error) {
    status.textContent = error && error.message ? error.message : 'Nie udało się opublikować dokumentów.';
  } finally {
    button.disabled = false;
  }
}
async function openSKMaterial(fileName, download = false) {
  const forceDownload = download || !fileName.endsWith('.pdf');
  // Open PDF previews in a new tab; other formats are downloaded as attachments.
  const tab = forceDownload ? null : window.open('', '_blank');
  try {
    const url = await window.SKAuth.getInstructorMaterialUrl(fileName, forceDownload);
    if (forceDownload) {
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
    } else if (tab && !tab.closed) {
      tab.opener = null;
      tab.location.replace(url);
    } else {
      window.location.assign(url);
    }
  } catch (error) {
    if (tab && !tab.closed) tab.close();
    window.alert(error && error.message ? error.message : 'Nie można otworzyć dokumentu.');
  }
}


/* Indywidualne legitymacje na bazie publicznych wzorów PL i EN.
   A6 jednostronne; bez testowych kodów QR i przykładowych danych ze wzorów. */
let credentialLanguage = 'pl';
function selectCredentialLanguage(language) {
  if (language !== 'pl' && language !== 'en') return;
  credentialLanguage = language;
  draw();
  document.querySelector('.sk-id-switch-button[aria-pressed="true"]')?.focus();
}
function renderInstructorCredential(state) {
  const profile = state.profile || {};
  const active = state.mode === 'active';
  const en = credentialLanguage === 'en';
  const fullName = mk(profile.display_name || (en ? 'DETAILS PENDING' : 'DANE DO UZUPEŁNIENIA'));
  const instructorId = mk(profile.instructor_id || (en ? 'ID PENDING' : 'NUMER DO NADANIA'));
  const expiry = profile.valid_until
    ? mk(en
      ? new Date(profile.valid_until + 'T12:00:00').toLocaleDateString('en-GB', {day:'2-digit', month:'short', year:'numeric'}).toUpperCase()
      : dateFormat(profile.valid_until))
    : (en ? 'NOT SET' : 'NIE USTALONO');
  const nameLen = String(profile.display_name || '').trim().length;
  const artwork = en
    ? 'assets/images/legitymacja-instruktora-miedzynarodowa.png?v=20261204-en-ncage'
    : 'assets/images/legitymacja-instruktora-wzor.png?v=20261205-round-pl';
  return '<article id="sk-instructor-id" class="sk-id-paper sk-id-paper-' + (en ? 'en' : 'pl') +
    '" aria-label="' + (en ? 'International Instructor ID' : 'Legitymacja instruktora STOP KRWOTOKOM SYSTEM') + ', format A6">' +
    '<img class="sk-id-artwork" src="' + artwork + '" alt="" aria-hidden="true">' +
    (en ? '<img class="sk-id-en-header" src="assets/images/id-en-digital-camo.svg" alt="" aria-hidden="true">' : '') +
    '<div class="sk-id-live sk-id-live-name"><span class="sk-id-a11y-label">' + (en ? 'Instructor: ' : 'Instruktor: ') + '</span>' +
      '<strong class="' + (nameLen > 27 ? 'sk-id-name-very-long' : nameLen > 19 ? 'sk-id-name-long' : '') + '">' + fullName + '</strong></div>' +
    '<div class="sk-id-live sk-id-live-number"><span class="sk-id-a11y-label">' + (en ? 'Instructor ID: ' : 'Numer instruktora: ') + '</span><strong>' + instructorId + '</strong></div>' +
    '<div class="sk-id-live sk-id-live-expiry"><span class="sk-id-a11y-label">' + (en ? 'Valid until: ' : 'Ważność legitymacji: ') + '</span><strong>' + expiry + '</strong></div>' +
    '<div class="sk-id-verification-note">' + (en ? 'VERIFY WITH ISSUER' : 'POTWIERDŹ U ORGANIZATORA') + '</div>' +
    '</article>';
}

async function printInstructorCredential() {
  const button = document.getElementById('sk-id-print-button');
  if (button) { button.disabled = true; button.textContent = 'Sprawdzanie danych…'; }
  try {
    if (!window.SKAuth || typeof window.SKAuth.refresh !== 'function') throw new Error('Brak połączenia z kontem.');
    const state = await window.SKAuth.refresh();
    if (state.mode !== 'active' || !state.profile ||
        !state.profile.instructor_id || !state.profile.display_name || !state.profile.valid_until) {
      throw new Error('Legitymację można wydrukować wyłącznie dla aktywnego, kompletnego profilu instruktora.');
    }
    if (current !== 'profile') return;
    // The verified refresh already dispatches sk:access and starts rendering the card.
    if (!document.getElementById('sk-instructor-id')) draw();
    const badge = document.getElementById('sk-instructor-id');
    if (!badge || typeof SKCredential === 'undefined' || !await SKCredential.ready(badge) ||
        !badge.isConnected || (!badge.querySelector('.sk-live-qr') && !badge.classList.contains('sk-issuer-only'))) {
      throw new Error('Nie udało się potwierdzić kodu QR. Odśwież profil i spróbuj ponownie.');
    }
    await Promise.all(Array.from(badge.querySelectorAll('img')).map(img =>
      img.complete ? Promise.resolve() : new Promise(resolve => {
        img.addEventListener('load', resolve, {once:true});
        img.addEventListener('error', resolve, {once:true});
      })
    ));
    if (!badge.isConnected || current !== 'profile' || getAuthState().mode !== 'active' ||
        !badge.querySelector('.sk-id-artwork')?.naturalWidth ||
        (badge.classList.contains('sk-id-paper-en') && !badge.querySelector('.sk-id-en-header')?.naturalWidth)) {
      throw new Error('Odśwież legitymację przed drukiem.');
    }
    // Chrome proposes the current page title as the PDF filename.
    // Use only the live, authenticated instructor name (not a hardcoded example).
    const safeName = String(state.profile.display_name).normalize('NFD')
      .replace(/\p{M}/gu, '').replace(/ł/g, 'l').replace(/Ł/g, 'L')
      .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80);
    const previousTitle = document.title;
    const onAfterPrint = () => { document.title = previousTitle; };
    document.title = 'Legitymacja_Instruktora_SKS_' + (safeName || 'Instruktor') + '_' + credentialLanguage.toUpperCase();
    window.addEventListener('afterprint', onAfterPrint, { once: true });
    try {
      window.print();
    } catch (printError) {
      window.removeEventListener('afterprint', onAfterPrint);
      onAfterPrint();
      throw printError;
    }
  } catch (error) {
    modal('Legitymacja instruktora', '<p>' + mk(error && error.message || 'Nie udało się przygotować legitymacji.') + '</p>');
  } finally {
    const currentButton = document.getElementById('sk-id-print-button');
    if (currentButton) { currentButton.disabled = !document.querySelector('#sk-instructor-id .sk-live-qr,#sk-instructor-id.sk-issuer-only'); currentButton.textContent = 'Zapisz jako PDF / drukuj A6'; }
  }
}

function drawConnectedPortal() {
  const state = getAuthState();
  const v = document.getElementById('view');
  if (!isSignedIn(state)) {
    drawGuest();
    if (state.mode === 'unavailable') v.insertAdjacentHTML('afterbegin',
      '<div class="notice">Nie można obecnie potwierdzić uprawnień. Spróbuj ponownie później.</div>');
    return;
  }
  if (current === 'materials') {
    drawMaterials(state);
    return;
  }
  if (current === 'courses') {
    if (state.mode === 'active') drawMyCourses();
    else v.innerHTML = head('Moje szkolenia', 'Rejestr prowadzonych szkoleń.') +
      '<section class="card"><p>Dostęp do rejestru wymaga aktywnej autoryzacji.</p></section>';
    return;
  }
  if (current === 'addCourse') {
    rememberSKCourseDraft();
    v.innerHTML = head('Dodaj szkolenie', 'Prosty wpis do rejestru SKS.') + renderSKAddCourse(state);
    return;
  }
  if (current === 'central') {
    if (state.isAdmin !== true) {
      v.innerHTML = head('Centrala SKS', 'Dostęp ograniczony.') +
        '<section class="card"><h2>Brak uprawnień</h2><p>Widok jest przeznaczony dla administratora Centrali SKS.</p></section>';
      return;
    }
    drawCentral(state);
    return;
  }
  const profile = state.profile || {};
  const active = state.mode === 'active';
  const id = mk(profile.instructor_id || 'Do nadania');
  const name = mk(profile.display_name || 'Konto instruktora');
  const expiry = profile.valid_until ? mk(dateFormat(profile.valid_until)) : 'Nie ustalono';
  const status = active ? 'Autoryzacja aktywna' : 'Autoryzacja nieaktywna';
  if (current === 'home') {
    const homeLink = (tab, symbol, title, detail) =>
      '<button type="button" class="sk-home-link" data-tab="' + tab + '" onclick="go(this.dataset.tab)">' +
      '<span class="sk-home-link-icon" aria-hidden="true">' + symbol + '</span>' +
      '<span class="sk-home-link-copy"><strong>' + title + '</strong><small>' + detail + '</small></span>' +
      '<span class="sk-home-link-arrow" aria-hidden="true">›</span></button>';
    const actions =
      homeLink('profile', '♙', 'Mój profil i ID', 'Kwalifikacje, legitymacja i licencja') +
      homeLink('courses', '▤', 'Moje szkolenia', 'Sprawdź zapisane szkolenia') +
      (state.isAdmin === true ? homeLink('central', '♜', 'Centrala SKS', 'Wszystkie konta i autoryzacje instruktorów') : '');
    v.innerHTML = head('Pulpit instruktora', 'Twój punkt startowy w systemie STOP KRWOTOKOM.') +
      '<div class="sk-home-overview">' +
      '<section class="card sk-home-greeting"><div class="eyebrow">TWOJE KONTO</div>' +
      '<h2>Witaj, ' + name + '</h2>' +
      '<p>Wybierz, czym chcesz się teraz zająć. Informacje o numerze SKS-I i dokumenty znajdziesz w swoim profilu.</p></section>' +
      '<section class="card sk-home-status"><h2>Status uprawnień</h2>' +
      '<p><span class="tag ' + (active ? 'green' : 'gold') + '">' + status + '</span></p>' +
      '<p class="sk-home-validity">Ważność: <strong>' + expiry + '</strong></p></section></div>' +
      '<h2 class="sk-home-heading">Szybki dostęp</h2>' +
      '<div class="sk-home-links">' + actions + '</div>';
    return;
  }

  if (current === 'profile') {
    const hasData = Boolean(profile.instructor_id && profile.display_name && profile.valid_until);
    const printing = active && hasData;
    const languageSwitch =
      '<div class="sk-id-switch" role="group" aria-label="Wersja legitymacji">' +
      '<button class="sk-id-switch-button" type="button" aria-pressed="' + (credentialLanguage === 'pl') + '" onclick="selectCredentialLanguage(\'pl\')">POLSKA</button>' +
      '<button class="sk-id-switch-button" type="button" aria-pressed="' + (credentialLanguage === 'en') + '" onclick="selectCredentialLanguage(\'en\')">ENGLISH</button></div>';
    const actions =
      '<section class="card sk-id-action-card"><div class="eyebrow">TWOJA LEGITYMACJA</div>' +
      '<h2>Legitymacja instruktora A6 · ' + (credentialLanguage === 'en' ? 'EN' : 'PL') + '</h2>' +
      '<p>Imię i nazwisko, numer oraz data ważności są pobierane z Twojego konta. Wybierz wersję polską lub angielską przed zapisaniem PDF.</p>' +
      '<button id="sk-id-print-button" type="button" class="button sk-id-print" ' +
      'disabled ' +
      'onclick="printInstructorCredential()">Zapisz jako PDF / drukuj A6</button>' +
      '<p class="subtle sk-id-availability">' +
      (printing
        ? 'Przed wydrukiem sprawdzimy ponownie aktualny status konta. W oknie drukowania wybierz „Zapisz jako PDF”.'
        : 'Drukowanie będzie dostępne po aktywowaniu licencji i uzupełnieniu danych przez organizatora.') +
      '</p></section>';
    const details =
      '<section class="card sk-id-detail-card"><h2>Dane i uprawnienia</h2>' +
      '<p><b>Numer instruktora:</b> ' + id + '</p>' +
      '<p><b>Adres konta:</b> ' + mk(state.email) + '</p>' +
      '<p><b>Ważność autoryzacji:</b> ' + expiry + '</p>' +
      '<p><span class="tag ' + (active ? 'green' : 'gold') + '">' + status + '</span></p>' +
      '<p class="subtle">Numer SKS-I pozostaje niezmienny przy odnowieniu licencji. Datę ważności i status określa Centrala SKS.</p></section>';
    const documents =
      '<section class="card sk-id-documents"><h2>Dokumenty systemowe</h2>' +
      '<div class="sk-id-document-links"><a href="regulamin-portalu.html">Regulamin portalu ↗</a>' +
      '<a href="polityka-prywatnosci.html">Polityka prywatności (RODO) ↗</a></div></section>';
    // Keep an unsaved entry when switching the card language or refreshing the same session.
    const pending = v.querySelector('#sk-qualification[data-pending]');
    const qualifications = active && typeof SKQualifications !== 'undefined' && window.SKAuth.myQualification
      ? '<section id="sk-qualification" class="card" aria-label="Kwalifikacje zawodowe"></section>' : '';
    v.innerHTML = head('Mój profil i ID', 'Twoje kwalifikacje, legitymacja i dane autoryzacji.') +
      '<div class="sk-profile-credential">' +
      '<div class="sk-id-preview-col">' + languageSwitch + renderInstructorCredential(state) + '</div>' +
      '<div class="sk-id-sidebar-col">' + actions + qualifications + details + documents + '</div></div>';
    if (qualifications) {
      const box = v.querySelector('#sk-qualification');
      if (pending && pending.dataset.owner === profile.instructor_id) box.replaceWith(pending);
      else SKQualifications.profile(box, profile.instructor_id);
    }
    if (printing && typeof SKCredential !== 'undefined') {
      SKCredential.mount(v.querySelector('#sk-instructor-id'), profile, credentialLanguage==='en');
    }
    return;
  }
  const titles = {courses:'Moje szkolenia', addCourse:'Dodaj szkolenie', materials:'Materiały'};
  const labels = {
    courses:'Ewidencja szkoleń i uczestników',
    addCourse:'Rejestracja nowego szkolenia',
    materials:'Biblioteka materiałów instruktorskich'
  };
  const title = titles[current] || 'Portal instruktora';
  v.innerHTML = head(title, '') + '<section class="card" style="max-width:770px">' +
    '<h2>' + (labels[current] || 'Moduł portalu') + '</h2>' +
    '<p>Ta funkcja nie jest jeszcze uruchomiona. Po podłączeniu bezpiecznego rejestru będzie dostępna na Twoim koncie.</p>' +
    '<p style="margin-top:18px"><button class="button secondary" onclick="go(\'profile\')">Mój profil i ID</button></p></section>';
}

// The same public check works before and after signing in. Never fetch the admin list here.
let stopNumberCheck;
function drawNumberCheck() {
  const view = document.getElementById('view');
  // Background session changes should not clear a number being entered.
  if (view.querySelector('#sk-number-check')) return;
  view.innerHTML = head('Sprawdź instruktora', 'Wpisz numer z legitymacji, aby sprawdzić, czy instruktor ma aktywne uprawnienia SKS.') +
    `<section class="card" id="sk-number-check" aria-label="Weryfikacja uprawnień instruktora">
      <form autocomplete="off" novalidate>
        <label for="sk-number-input">Numer instruktora SKS-I</label>
        <div class="sk-number-fields">
          <input id="sk-number-input" type="text" required maxlength="40" autocapitalize="characters"
            spellcheck="false" placeholder="SKS-I-RRRR-NNN" aria-describedby="sk-number-help" enterkeyhint="search">
          <button type="submit" class="button">Sprawdź</button>
        </div>
        <p id="sk-number-help">Wpisz pełny numer, np. SKS-I-2026-123, lub samą część 2026-123.</p>
        <div role="status" aria-live="polite" aria-atomic="true" class="sk-number-result"></div>
      </form>
      <div class="sk-number-footer">
        <p>Aby potwierdzić, do kogo należy numer, zeskanuj kod QR na legitymacji i porównaj imię i nazwisko.</p>
        <button type="button" class="button secondary" onclick="showContact()">Kontakt z Centralą</button>
      </div>
    </section>`;
  const form = view.querySelector('#sk-number-check form');
  const input = form.querySelector('input');
  const submit = form.querySelector('button');
  const result = form.querySelector('[role=status]');
  let pending;
  function show(state, title, detail) {
    result.dataset.state = state;
    const strong = document.createElement('strong');
    strong.textContent = title;
    const note = document.createElement('span');
    note.textContent = detail;
    result.replaceChildren(strong, note);
  }
  function reset() {
    pending?.abort();
    pending = null;
    submit.disabled = false;
    input.removeAttribute('aria-invalid');
    result.replaceChildren();
  }
  stopNumberCheck = reset;
  input.addEventListener('input', reset);
  form.onsubmit = async event => {
    event.preventDefault();
    if (pending) return;
    const value = input.value.trim().toUpperCase().replace(/[‐‑‒–—−]/g, '-').replace(/\s+/gu, '');
    const match = /^(?:SKS-?I-?)?([0-9]{4})-?([0-9]{3})$/.exec(value);
    if (!match) {
      input.setAttribute('aria-invalid','true');
      show('invalid','Sprawdź format numeru','Podaj rok i trzy cyfry numeru, np. SKS-I-2026-123.');
      input.focus();
      return;
    }
    const number = 'SKS-I-' + match[1] + '-' + match[2];
    input.value = number;
    input.removeAttribute('aria-invalid');
    const req = new AbortController();
    pending = req;
    const timeout = setTimeout(() => req.abort(), 10000);
    submit.disabled = true;
    show('loading','Sprawdzamy numer…',number);
    try {
      const cfg = window.SK_PORTAL_CONFIG;
      const response = await fetch(cfg.supabaseUrl + '/rest/v1/rpc/sks_verify_instructor_number', {
        method:'POST', headers:{apikey:cfg.publishableKey, 'Content-Type':'application/json'},
        body:JSON.stringify({p_number:number}), cache:'no-store', credentials:'omit',
        redirect:'error', referrerPolicy:'no-referrer', signal:req.signal
      });
      if (!response.ok && response.status !== 429) throw new Error();
      const data = response.status === 429 ? {status:'limited'} : await response.json();
      if (pending !== req || !form.isConnected) return;
      if (data?.status === 'limited') {
        show('limited','Zbyt wiele prób','Odczekaj minutę i spróbuj ponownie.');
        return;
      }
      if (!['active','unconfirmed'].includes(data?.status) || !Number.isFinite(Date.parse(data.checked_at))) {
        throw new Error();
      }
      const time = new Date(data.checked_at).toLocaleString('pl-PL', {
        timeZone:'Europe/Warsaw', dateStyle:'short', timeStyle:'medium'
      });
      const stamp = number + ' · ' + time + ' (czas polski)';
      if (data.status === 'active') show('active','Uprawnienia aktywne',stamp);
      else show('unconfirmed','Nie potwierdzono aktywnych uprawnień',
        stamp + '\nSprawdź numer na legitymacji lub skontaktuj się z Centralą SKS.');
    } catch {
      if (pending === req && form.isConnected) {
        show('error','Nie udało się sprawdzić numeru','Brak odpowiedzi z rejestru. Spróbuj ponownie za chwilę.');
      }
    } finally {
      clearTimeout(timeout);
      if (pending === req) { pending = null; submit.disabled = false; }
    }
  };
}

function draw() {
  if (current === 'verify') return drawNumberCheck();
  stopNumberCheck?.();
  stopNumberCheck = null;
  if (window.SKAuth && window.SKAuth.isConfigured()) drawConnectedPortal();
  else drawGuest();
}

function go(name, updateAddress = true) {
  if (!tabs.some(tab => tab[2] === name)) name = 'home';
  current = name;
  nav();
  updatePortalChrome();
  document.getElementById('crumb').textContent = tabs.find(tab => tab[2] === name)?.[0] || 'Pulpit instruktora';
  draw();
  window.scrollTo(0, 0);
  // Re-verify the profile on navigation; the access event redraws it with fresh server data.
  if (name === 'profile' && window.SKAuth?.isConfigured()) {
    window.SKAuth.refresh().catch(() => {});
  }
  if (updateAddress && !document.body.classList.contains('guest-mode')) {
    const route = '#panel/' + name;
    if (location.hash !== route) location.hash = route;
  }
}

function modal(title, content) {
  document.getElementById('modalContent').innerHTML = '<div class="modal-head"><h2>' + mk(title) +
    '</h2><button class="close" aria-label="Zamknij" onclick="closeModal()">✕</button></div>' + content;
  document.getElementById('modal').classList.add('show');
}
function closeModal() { document.getElementById('modal').classList.remove('show'); }
function authPrompt() {
  modal('Dostęp instruktorski',
    '<p>Dostęp do portalu przyznaje organizator po potwierdzeniu kwalifikacji.</p>' +
    '<div class="access-choices"><div class="access-choice"><h3>Masz konto?</h3>' +
    '<p>Zaloguj się przy użyciu adresu e-mail i własnego hasła.</p>' +
    '<a class="button" href="konto.html">Zaloguj się</a></div>' +
    '<div class="access-choice"><h3>Potrzebujesz dostępu?</h3>' +
    '<p>Skontaktuj się z organizatorem programu.</p>' +
    '<button class="button secondary" type="button" onclick="showContact()">Pokaż kontakt</button></div></div>');
}
async function logoutAccount() {
  try { await window.SKAuth.signOut(); }
  catch (error) { modal('Wylogowanie', '<p>' + mk(error.message) + '</p>'); return; }
  skCourseRows = [];
  skCourseEditingId = null;
  go('home');
}
function openCentresWindow() { window.open('./#osrodki', '_blank', 'noopener'); }

function setPublicMenu(open) {
  document.getElementById('mainPublicNav')?.classList.toggle('open', open);
  document.querySelector('.mobile-menu-btn')?.setAttribute('aria-expanded', String(open));
}
function togglePublicMenu() {
  setPublicMenu(!document.getElementById('mainPublicNav')?.classList.contains('open'));
}
function showContact() {
  closeModal();
  setPublicMenu(false);
  const dialog = document.getElementById('sk-contact-dialog');
  document.getElementById('sk-contact-status').textContent = '';
  if (dialog && !dialog.open) dialog.showModal();
}
async function copyContactEmail() {
  const email = document.getElementById('sk-contact-email').textContent.trim();
  const status = document.getElementById('sk-contact-status');
  try {
    await navigator.clipboard.writeText(email);
    status.textContent = 'Skopiowano adres e-mail.';
  } catch (_) {
    status.textContent = 'Zaznacz adres i skopiuj go ręcznie.';
  }
}
function scrollPublic(id) {
  setPublicMenu(false);
  document.getElementById(id)?.scrollIntoView({
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
  });
}
function setPortalMode(panel) {
  if (!panel && current === 'verify') {
    stopNumberCheck?.();
    stopNumberCheck = null;
    document.getElementById('view').replaceChildren();
  }
  document.getElementById('visitor').style.removeProperty('display');
  document.querySelector('.shell').style.removeProperty('display');
  document.body.classList.toggle('guest-mode', !panel);
  setPublicMenu(false);
}
function showPanel(tab = 'home', updateAddress = true) {
  closeModal();
  setPortalMode(true);
  go(tab, false);
  if (updateAddress) {
    const target = '#panel/' + tab;
    if (location.hash !== target) location.hash = target;
  }
}
function demoEntry() {
  setPublicMenu(false);
  const dialog = document.getElementById('sk-instructor-entry-dialog');
  if (dialog && !dialog.open) dialog.showModal();
}
function backPublic() {
  closeModal();
  setPortalMode(false);
  if (location.hash !== '#start') location.hash = '#start';
  window.scrollTo({top:0, behavior:'instant'});
}
function syncRouteFromAddress() {
  let hash;
  try { hash = decodeURIComponent(location.hash.slice(1)); } catch (_) { hash = 'start'; }
  if (hash === 'panel' || hash.startsWith('panel/')) {
    const requested = hash.split('/')[1] || 'home';
    const tab = tabs.some(entry => entry[2] === requested) ? requested : 'home';
    if (document.body.classList.contains('guest-mode') || current !== tab) showPanel(tab, false);
  } else if (!document.body.classList.contains('guest-mode')) {
    closeModal();
    setPortalMode(false);
  }
}
function showCentreInfo() {
  modal('Ośrodki licencjonowane STOP KRWOTOKOM SYSTEM',
    '<p>Uruchamiamy sieć czterech ośrodków licencjonowanych w różnych częściach Polski. Trwa rekrutacja kandydatów do prowadzenia ośrodków.</p>' +
    '<p>Koordynatorem merytorycznym ośrodka jest ratownik medyczny będący instruktorem systemu. Po zatwierdzeniu ośrodek otrzymuje własny identyfikator i może stosować swoje oznaczenie obok marki systemu na dokumentach.</p>' +
    '<p style="margin-top:14px"><button class="button secondary" type="button" onclick="showContact()">Zapytaj o licencję ośrodka</button></p>');
}

document.getElementById('modal').addEventListener('click', event => {
  if (event.target.id === 'modal') closeModal();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') { closeModal(); setPublicMenu(false); }
});
document.getElementById('mainPublicNav')?.addEventListener('click', event => {
  if (event.target.closest('a[href^="#"]')) setPublicMenu(false);
});
window.addEventListener('hashchange', syncRouteFromAddress);
window.addEventListener('sk:access', () => {
  if (!document.body.classList.contains('guest-mode')) {
    if (!isSignedIn(getAuthState())) closeModal();
    nav(); updatePortalChrome(); draw();
  }
});
function mountSessionNotice() {
  const notice = document.createElement('aside');
  notice.className = 'sk-session-notice';
  notice.setAttribute('role', 'status');
  notice.setAttribute('aria-live', 'polite');
  notice.hidden = true;
  notice.innerHTML = '<strong></strong><p></p><div class="sk-session-actions">' +
    '<button type="button" class="sk-session-keep">Pozostań zalogowany</button>' +
    '<button type="button" class="sk-session-logout">Wyloguj teraz</button></div>';
  document.body.appendChild(notice);
  const title = notice.querySelector('strong');
  const message = notice.querySelector('p');
  const keep = notice.querySelector('.sk-session-keep');
  function update() {
    const timing = window.SKAuth?.getSessionTiming();
    notice.hidden = !timing?.warning || document.body.classList.contains('guest-mode');
    if (notice.hidden) return;
    if (timing.reason === 'maximum') {
      title.textContent = 'Sesja kończy się po 24 godzinach';
      message.textContent = 'Zapisz zmiany. W ciągu 5 minut trzeba będzie zalogować się ponownie.';
      keep.hidden = true;
    } else {
      title.textContent = 'Niedługo nastąpi wylogowanie';
      message.textContent = 'Brak aktywności. Sesja wygaśnie w ciągu 5 minut.';
      keep.hidden = false;
    }
  }
  keep.addEventListener('click', () => { window.SKAuth.extendSession(); update(); });
  notice.querySelector('.sk-session-logout').addEventListener('click', logoutAccount);
  window.addEventListener('sk:session-timing', update);
  window.addEventListener('sk:access', update);
  update();
}
mountSessionNotice();
if (window.SKAuth?.isConfigured()) window.SKAuth.init().catch(() => {});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && window.SKAuth?.isConfigured()) window.SKAuth.refresh();
});
go('home', false);
syncRouteFromAddress();

