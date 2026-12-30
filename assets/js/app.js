'use strict';

// Publiczna strona i portal korzystają z rzeczywistej sesji Supabase.
// Moduły szkoleń i certyfikatów są udostępniane dopiero po podłączeniu rejestrów.
const tabs = [
  ['Pulpit', '▦', 'home'],
  ['Moje szkolenia', '▤', 'courses'],
  ['Dodaj szkolenie', '＋', 'addCourse'],
  ['Przybornik', '<svg width="19" height="19" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="15" rx="3"/><path d="M8 6V3h8v3M3 11h18M10 10v3h4v-3"/></svg>', 'przybornik'],
  ['Ankiety QR', '▦', 'ankiety-qr'],
  ['Materiały', '▥', 'materials'],
  ['Mój profil i ID', '♙', 'profile'],
  ['Moja wizytówka', '◎', 'wizytowka'],
  ['Wizytówki', '◎', 'katalog'],
  ['Weryfikacja certyfikatu', '◇', 'verify'],
  ['Centrala SKS', '♜', 'central']
];
const guestCards = [
  {name:'przybornik', icon:'<svg width="19" height="19" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="15" rx="3"/><path d="M8 6V3h8v3M3 11h18M10 10v3h4v-3"/></svg>', title:'Zobacz Przybornik', detail:'Statystyki, kalendarz i ankiety QR dostępne po zalogowaniu.'},
  {name:'profile', icon:'♙', title:'Mój profil i ID', detail:'Numer instruktora i ważność autoryzacji.'},
  {name:'courses', icon:'▤', title:'Moje szkolenia', detail:'Ewidencja prowadzonych szkoleń.'},
  {name:'addCourse', icon:'＋', title:'Dodaj szkolenie', detail:'Rejestrowanie terminów i uczestników.'},
  {name:'materials', icon:'▥', title:'Materiały', detail:'Dokumenty i zasoby instruktorskie.'},
  {name:'centres', icon:'⌂', title:'Ośrodki szkoleniowe', detail:'Informacje dla ośrodków współpracujących.'}
];
let current = 'home';
// Ankiety otwierają się w tym samym portalu. Karta konta pozostaje jedynym źródłem sesji.
let skQrFocus='',skQrSkin=0,skQrResults=false;
function openMyQrResults(){
  const s=getAuthState();
  if(!s.qrEnabled || !(skHasQr() || (dualPortal(s) && centralView(s))))return;
  skQrFocus='';skQrResults=true;
  try{go('ankiety-qr')}finally{skQrResults=false}
}
function skHasQr(){
  const s=getAuthState();
  return personalKit(s) && s.qrEnabled===true;
}
function skQrAction(id,caption='Ankieta QR'){
  if(!skHasQr()||!/^([a-f0-9]{8})-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))return '';
  return '<button type="button" class="sk-course-action" style="min-height:44px;white-space:nowrap" data-course-qr="'+mk(id)+'">'+mk(caption)+'</button>';
}
document.addEventListener('click',e=>{
  const selected=e.target.closest?.('[data-course-qr]');
  if(!selected||!skHasQr()||!['courses','przybornik'].includes(current))return;
  const id=selected.dataset.courseQr;
  if(!skQrAction(id))return;
  skQrFocus='s'+id.replaceAll('-','');
  go('ankiety-qr');
  if(current!=='ankiety-qr')skQrFocus='';
});
function detachQr(){
  window.SKSurvey=undefined;
  skQrFocus='';
  const el=document.getElementById('sk-survey');
  if(el)el.remove();
}
function renderQr(){
  const view=document.getElementById('view'),s=getAuthState();
  if(!skHasQr()){
    detachQr();
    view.innerHTML=head('Ankiety QR',s.mode==='active'?'Nie udało się potwierdzić dostępu do ankiet. Odśwież portal.':'Zaloguj się, aby otworzyć ankiety szkolenia.')+
      '<button class="button secondary" type="button" onclick="go(\'przybornik\')">Wróć do Przybornika</button>';
    return;
  }
  const who=s.profile.instructor_id;
  if(window.SKSurvey?.valid(who) && view.querySelector('#sk-survey'))return;
  const selected=skQrFocus,results=skQrResults;detachQr();
  const frame=document.createElement('iframe');
  frame.id='sk-survey';
  frame.title='Ankiety QR dla moich szkoleń';
  frame.referrerPolicy='no-referrer';
  frame.style.cssText='display:block;width:100%;height:78vh;height:clamp(430px,78dvh,1020px);border:0;border-radius:16px;background:#fff';
  const valid=key=>frame.isConnected && current==='ankiety-qr' && !document.body.classList.contains('guest-mode') &&
    key===who && getAuthState().profile?.instructor_id===who && skHasQr();
  const ensure=key=>{if(!valid(key))throw Error('Widok ankiety jest już nieaktywny.')};
  const call=async(key,op,body)=>{
    ensure(key);
    if(op==='central')throw Error('Podsumowania są dostępne w Centrali.');
    const result=await window.SKAuth.qrCall(op,body);
    ensure(key);return result;
  };
  window.SKSurvey=Object.freeze({
    user:()=>who,valid,course:()=>selected,results:()=>results,call,
    back:()=>valid(who)&&go('przybornik'),
    skin:()=>['classic','hard','tactical','pink'][skQrSkin]||'classic',
    register:()=>valid(who)&&go('addCourse'),
    activity:()=>{if(valid(who))window.SKAuth.qrActivity()},
    remember:id=>{if(valid(who)&&/^s[a-f0-9]{32}$/.test(id))skQrFocus=id;}
  });
  const back=document.createElement('button');
  back.type='button';back.className='button secondary';back.style.cssText='min-height:44px;margin:0 0 10px';
  back.textContent='← Wróć do Przybornika';back.onclick=()=>go('przybornik');
  view.replaceChildren(back,frame);
  frame.src='assets/ankiety-qr.html?v=20261230-qr1#ankiety-qr';
}
async function renderSharedQr(slot,version){
  if(!getAuthState().qrEnabled || !centralView(getAuthState()))return;
  const valid=()=>version===centralDrawVersion && current==='central' && centralView(getAuthState()) && slot.isConnected;
  const clear=()=>slot.querySelectorAll('[data-qr-summary]').forEach(n=>n.remove());
  try{
    const rows=await window.SKAuth.qrCall('central');
    if(!valid()||!Array.isArray(rows))return;
    clear();
    const map=new Map(rows.map(r=>[r.course_id,r]));
    slot.querySelectorAll('[data-qr-course]').forEach(node=>{
      const r=map.get(node.dataset.qrCourse);
      if(!r||!Number.isInteger(r.n)||r.n<5||!Number.isFinite(r.avg)||r.avg<1||r.avg>5)return;
      const el=document.createElement('small');el.dataset.qrSummary='';el.style.display='block';
      el.textContent='Ankieta QR · '+r.avg.toFixed(2).replace('.',',')+' / 5 · odpowiedzi '+r.n;
      node.append(el);
    });
  }catch{if(valid())clear()}
}
document.addEventListener('visibilitychange',()=>{
  const slot=document.getElementById('sk-central-course-slot');
  if(!slot||current!=='central')return;
  if(document.hidden)slot.querySelectorAll('[data-qr-summary]').forEach(n=>n.remove());
  else renderSharedQr(slot,centralDrawVersion);
});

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

const dualPortal = s => s.isAdmin === true && s.mode === 'active' &&
  !!s.profile?.instructor_id && typeof s.instructorView === 'boolean';
const centralView = s => s.isAdmin === true && !s.instructorView;
const personalKit = s => s.mode === 'active' && !!s.profile?.instructor_id &&
  (!s.isAdmin || (dualPortal(s) && s.instructorView));

function syncPortalView(tab) {
  // Deep links and Back/Forward must use the same view as the buttons.
  if ((tab === 'central' || tab === 'przybornik' || tab === 'ankiety-qr' || tab === 'wizytowka') && dualPortal(getAuthState())) {
    window.SKAuth.setInstructorView(tab === 'przybornik' || tab === 'ankiety-qr' || tab === 'wizytowka');
  }
}

function nav() {
  const state = getAuthState();
  document.getElementById('nav').innerHTML = tabs.filter(tab => ['home','courses','addCourse','przybornik','materials','profile','wizytowka'].includes(tab[2])).map(tab => {
    const locked = tab[2] !== 'przybornik' && !isSignedIn(state);
    return '<button type="button" class="nav-item ' + (current === tab[2] ? 'active ' : '') +
      (locked ? 'nav-guest' : '') + '" onclick="go(\'' + tab[2] + '\')">' +
      '<span class="nav-icon">' + tab[1] + '</span><span class="nav-label">' + tab[0] + '</span>' +
      (locked ? '<span class="nav-lock" aria-label="Wymaga zalogowania">🔒</span>' : '') + '</button>';
  }).join('') +
  (isSignedIn(state) && centralView(state) ?
    '<div class="sk-central-nav-label">ZARZĄDZANIE SYSTEMEM</div>' +
    '<button type="button" class="nav-item sk-central-link ' + (current === 'central' ? 'active' : '') +
    '" onclick="go(\'central\')"><span class="nav-icon">♜</span><span class="nav-label">Centrala SKS</span></button>' : '') +
  '<button type="button" class="nav-verify-link" onclick="go(\'verify\')">◇ Sprawdź certyfikat</button>';
}

function updatePortalChrome() {
  const state = getAuthState();
  const signed = isSignedIn(state);
  const status = document.getElementById('portal-status');
  const controls = document.getElementById('portal-controls');
  if (dualPortal(state)) {
    status.className = 'sk-view-modes';
    status.setAttribute('role','group');
    status.setAttribute('aria-label','Tryb portalu');
    status.innerHTML =
      '<button type="button" data-view="central" aria-pressed="' + !state.instructorView + '">Centrala</button>' +
      '<button type="button" data-view="przybornik" aria-pressed="' + state.instructorView + '">Tryb instruktora</button>';
  } else {
    status.removeAttribute('role');
    status.removeAttribute('aria-label');
    status.className = 'pill' + (state.mode === 'active' ? '' : ' visitor');
    status.textContent = signed && state.isAdmin === true ? 'Centrala SKS · administrator' :
      state.mode === 'active' ? 'Instruktor · aktywny' :
      state.mode === 'blocked' ? 'Autoryzacja nieaktywna' : 'Niezalogowany';
  }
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
  if (current === 'verify') {
    v.innerHTML = head('Weryfikacja dokumentów', 'Publiczna weryfikacja będzie dostępna po uruchomieniu rejestru.') +
      '<section class="card"><h2>Weryfikacja certyfikatów</h2><p>Rejestr nie jest jeszcze aktywny. W sprawie potwierdzenia uprawnień skontaktuj się z organizatorem.</p><p style="margin-top:16px"><button class="button secondary" type="button" onclick="showContact()">Kontakt</button></p></section>';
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
    '<section id="sk-diag7" aria-label="Diagnostyka SKS" hidden></section>' +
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
    if (version !== centralDrawVersion || current !== 'central' || !centralView(getAuthState())) return;
    const instructors = desk ? desk.profiles : await window.SKAuth.listCentralInstructors();
    if (version !== centralDrawVersion || current !== 'central' || !centralView(getAuthState())) return;
    v.innerHTML = head('Centrala SKS', 'Zarządzanie ogólnopolskim systemem instruktorów.') +
      '<div style="margin-bottom:16px"><button type="button" class="button secondary" onclick="go(\'katalog\')">Wizytówki</button>' +
      (state.qrEnabled && dualPortal(state) ? '<button type="button" class="button secondary" style="min-height:44px;margin:6px" data-my-results onclick="openMyQrResults()">Moje wyniki ankiet</button>' : '') + '</div>' +
      renderCentralInstructors(instructors, !!desk);
    if (window.SKSPilot7) {
      Promise.resolve().then(() => window.SKSPilot7.mount(v.querySelector('#sk-diag7'), version)).catch(() => {});
    }
    if (desk) {
      if (typeof SKQualifications !== 'undefined') SKQualifications.registry(desk.profiles, version);
      drawInstructorDesk(version, desk, feedback);
    }
    else document.getElementById('sk-instructor-desk').textContent =
      'Nie udało się pobrać listy zdanych egzaminów. Odśwież Centralę, aby spróbować ponownie.';
    if (typeof drawCentralExamInvitations === 'function') drawCentralExamInvitations(version);
    try {
      const courses = await window.SKAuth.listCentralCourses();
      if (version !== centralDrawVersion || current !== 'central' || !centralView(getAuthState())) return;
      const slot = document.getElementById('sk-central-course-slot');
      if (slot) { slot.innerHTML = renderCentralCourses(courses); renderSharedQr(slot,version); }
    } catch (_) {
      if (version !== centralDrawVersion || current !== 'central' || !centralView(getAuthState())) return;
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
    '<td data-qr-course="' + mk(row.id) + '">' + mk(row.location_name) + '</td>' +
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
    if (current === 'addCourse') go('courses');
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
    '<div class="sk-my-course-actions" style="display:flex;flex-wrap:wrap;gap:6px">' + skQrAction(row.id) +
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
      (centralView(getAuthState())
        ? '<p><a href="https://github.com/karolhuzarski-maker/stop-krwotokom-system/blob/main/backend/005_training_registry.sql" target="_blank" rel="noopener noreferrer">Skrypt 005 do uruchomienia w Supabase ↗</a></p>' : '') +
      '</section>';
  }
}

const skMaterialCatalogue = [
  {names:['SKS_Komplet_1.0.pdf'], code:'SKS', title:'Komplet materiałów',
    detail:'Preambuła, karta programu, standard i prezentacja w jednym pliku z zakładkami. 50 stron.', version:'WERSJA 1.0'},
  {names:['SK-01_Preambula_SKS_1.0.pdf'], code:'SK-01', title:'Preambuła',
    detail:'Cele i zasady STOP KRWOTOKOM SYSTEM. 2 strony.', version:'WERSJA 1.0'},
  {names:['SK-02_Karta_programu_SKS_1.0.pdf'], code:'SK-02', title:'Karta programu',
    detail:'Pięć modułów kursu podstawowego, organizacja ćwiczeń i warunki ukończenia. 6 stron.', version:'WERSJA 1.0'},
  {names:['SK-03_Standard_szkoleniowy_SKS_1.0.pdf'], code:'SK-03', title:'Standard szkoleniowy',
    detail:'Techniki, scenariusze i kryteria oceny. Zawiera kartę dla świadka i interaktywną kartę obserwacji. 16 stron.', version:'WERSJA 1.0'},
  {names:['SKS-P01_Kurs_podstawowy_1.0.pdf'], code:'SKS-P01', title:'Prezentacja kursu podstawowego',
    detail:'26 slajdów ze źródłami. Prowadząc kurs dla świadków, przejdź ze slajdu 17 do 20, aby pominąć część dla KPP+.', version:'WERSJA 1.0'}
];
function skMaterialHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[ch]);
}
function renderSKMaterials(files, isAdmin) {
  const available = new Set(files.map(file => file.name));
  const known = new Set(skMaterialCatalogue.flatMap(doc => doc.names));
  const catalogue = skMaterialCatalogue.map(doc => {
    const corrected = doc.names[0].replace(/_1[.]0[.]pdf$/, '_1.0.1.pdf');
    if (corrected === doc.names[0]) return doc;
    known.add(corrected);
    return available.has(corrected)
      ? { ...doc, names: [corrected], version: 'WERSJA 1.0.1' }
      : doc;
  });
  const extras = files.filter(file => !known.has(file.name)).map(file => ({
    names:[file.name], code:'SKS', title:file.name.replace(/[.][^.]+$/, '').replace(/_/g, ' '),
    detail:'Materiał instruktorski', version:''
  }));
  const cards = [...catalogue, ...extras].map(doc => {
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
  return '<div class="sk-material-intro"><p>Pobierz cały komplet lub wybierz osobny dokument.</p></div>' +
    '<div class="sk-material-grid">' + cards + '</div>' + admin +
    '<p class="subtle" style="margin-top:18px">Standard SK-03, prezentacja i scalony komplet są przeznaczone wyłącznie dla autoryzowanych instruktorów SKS.</p>';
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
    library.innerHTML = renderSKMaterials(files, centralView(latest));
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
    if (current === 'materials' && input.isConnected) go('materials', false);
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
  if (current === 'wizytowka' || current === 'katalog') {
    const adminView = current === 'katalog';
    if (adminView && !centralView(state)) { v.innerHTML = head('Brak uprawnień', 'Dostęp wyłącznie dla Centrali SKS.'); return; }
    const key = [current,state.profile?.instructor_id,state.mode,state.isAdmin,state.instructorView].join('/');
    if (v.querySelector('#sk-directory')?.dataset.mount === key) return;
    v.innerHTML = (adminView ? '<p><button class="button secondary" onclick="go(\'central\')">Centrala SKS</button></p>' : '') + '<div id="sk-directory"></div>';
    const slot = v.querySelector('#sk-directory');
    slot.dataset.mount = key;
    if (!window.SKSDirectory || !window.SKSFields || !window.SKAuth?.directory) {
      slot.textContent = 'Moduł wizytówek jest niedostępny. Odśwież stronę i spróbuj ponownie.';
      return;
    }
    window.SKSDirectory.mount(slot, adminView ? 'admin' : 'editor');
    return;
  }
  if (current === 'verify') return drawGuest();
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
    if (!centralView(state)) {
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
      homeLink('wizytowka', '◎', 'Moja wizytówka', 'Profil w wyszukiwarce STOP KRWOTOKOM SYSTEM') +
      homeLink('courses', '▤', 'Moje szkolenia', 'Sprawdź zapisane szkolenia') +
      homeLink('przybornik', '<svg width="19" height="19" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="15" rx="3"/><path d="M8 6V3h8v3M3 11h18M10 10v3h4v-3"/></svg>', 'Przybornik instruktora', active && profile.instructor_id && (!state.isAdmin || dualPortal(state)) ? 'Kalendarz i statystyki szkoleń' : 'Zobacz podgląd funkcji') +
      (centralView(state) ? homeLink('central', '♜', 'Centrala SKS', 'Wszystkie konta i autoryzacje instruktorów') : '');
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

function draw() {
  if (current === 'ankiety-qr') return renderQr();
  if (current === 'przybornik') return skViewKit('assets/');
  if (window.SKAuth && window.SKAuth.isConfigured()) drawConnectedPortal();
  else drawGuest();
}

function focusPortalBar() {
  const bar = document.querySelector('.topbar');
  window.scrollTo({top:window.scrollY + bar.getBoundingClientRect().top, behavior:'instant'});
}
function directoryDirty() {
  return current === 'wizytowka' && !!document.querySelector('#sk-directory [data-changed="yes"]');
}
window.addEventListener('beforeunload',event=>{
  if (directoryDirty() || (current==='ankiety-qr' && document.getElementById('sk-survey')?.contentWindow?.kitDirty?.())) { event.preventDefault(); event.returnValue = ''; }
});
function canLeaveForView(name) {
  if(current==='ankiety-qr' && current!==name && document.getElementById('sk-survey')?.contentWindow?.kitCanLeave?.()===false)return false;
  if(name==='ankiety-qr' && current==='courses' && (skCourseSaving||skCourseMutationBusy))return false;
  if(name==='ankiety-qr' && current==='courses'){
    const f=document.getElementById('sk-course-edit-form');
    if(f&&[...f.elements].some(e=>e.defaultValue!=null&&e.value!==e.defaultValue)&&!window.confirm('Odrzucić niezapisane zmiany w szkoleniu?'))return false;
  }
  if (current !== name && directoryDirty() &&
      !window.confirm('Masz niezapisane zmiany w wizytówce. Opuścić edytor i odrzucić zmiany?')) return false;
  if (!dualPortal(getAuthState()) || current === name ||
      (name !== 'przybornik' && name !== 'central' && name !== 'wizytowka' && name !== 'katalog' && !(name==='ankiety-qr'&&current==='central'))) return true;
  const draft = document.querySelector('#ex-create:not([hidden]) input[name="recipient"]:not([readonly])');
  if (draft?.value.trim()) {
    return window.confirm('Masz niewysłane zaproszenie. Zmienić widok i wyczyścić formularz?');
  }
  const editing = document.getElementById('sk-course-edit-form');
  return !editing || ![...editing.elements].some(e => e.defaultValue != null && e.value !== e.defaultValue) ||
    window.confirm('Masz niezapisane zmiany w szkoleniu. Zmienić widok i je odrzucić?');
}

function go(name, updateAddress = true) {
  if (!tabs.some(tab => tab[2] === name)) name = 'home';
  if (!canLeaveForView(name)) {
    if (!updateAddress) history.replaceState(history.state, '', '#panel/' + current);
    return;
  }
  if (current === 'central' && name !== current) ++centralDrawVersion;
  if(current==='ankiety-qr' && name!==current)detachQr();
  syncPortalView(name);
  current = name;
  nav();
  updatePortalChrome();
  document.getElementById('crumb').textContent = tabs.find(tab => tab[2] === name)?.[0] || 'Pulpit instruktora';
  draw();
  const kitPreview = name === 'przybornik' && document.getElementById('sk-kit-preview');
  if ((kitPreview || dualPortal(getAuthState()) || skHasQr()) && (name === 'przybornik' || name === 'central' || name === 'ankiety-qr') &&
      window.matchMedia('(max-width:660px)').matches) {
    focusPortalBar();
  } else window.scrollTo(0, 0);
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
  document.getElementById('visitor').style.removeProperty('display');
  document.querySelector('.shell').style.removeProperty('display');
  if (!panel && current==='ankiety-qr')detachQr();
  if (!panel && ['przybornik','katalog','wizytowka','ankiety-qr'].includes(current)) document.getElementById('view').replaceChildren();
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
  if ((directoryDirty() || current==='ankiety-qr') && !canLeaveForView('public')) return;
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
    if ((directoryDirty() || current==='ankiety-qr') && !canLeaveForView('public')) {
      history.replaceState(history.state,'','#panel/' + current);
      return;
    }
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
// Both public routes use the height of the collapsed header (including the mobile panel button).
function initInstructorPaths() {
  const visitor = document.getElementById('visitor');
  const header = visitor?.querySelector('.sitebar');
  const nav = document.getElementById('mainPublicNav');
  const link = nav?.querySelector('a[href="#instruktor"]');
  const section = document.getElementById('instruktor');
  if (!header || !link || !section) return;

  let headerHeight = 0;
  function highlight() {
    const rect = section.getBoundingClientRect();
    const edge = headerHeight + 40;
    const active = rect.top <= edge && rect.bottom > edge;
    if (active && !link.hasAttribute('aria-current')) link.setAttribute('aria-current', 'location');
    if (!active && link.hasAttribute('aria-current')) link.removeAttribute('aria-current');
  }
  function sizeHeader() {
    if (nav.classList.contains('open') || !header.offsetHeight) return;
    headerHeight = header.offsetHeight;
    visitor.style.setProperty('--sk-path-header', headerHeight + 'px');
    highlight();
  }
  sizeHeader();
  if ('ResizeObserver' in window) new ResizeObserver(sizeHeader).observe(header);
  else window.addEventListener('resize', sizeHeader);
  window.addEventListener('scroll', highlight, {passive: true});
}
initInstructorPaths();
document.getElementById('portal-status').addEventListener('click', event => {
  const button = event.target.closest('button[data-view]');
  if (!button || !dualPortal(getAuthState()) || button.dataset.view === current) return;
  go(button.dataset.view);
  document.querySelector('#portal-status [aria-pressed="true"]')?.focus({preventScroll:true});
});
window.addEventListener('hashchange', syncRouteFromAddress);
window.addEventListener('sk:access', () => {
  if(!isSignedIn(getAuthState())){skQrSkin=0;detachQr();}
  if (document.body.classList.contains('guest-mode') && current==='przybornik') {
    document.getElementById('view').replaceChildren();
  }
  if (!document.body.classList.contains('guest-mode')) {
    if (!isSignedIn(getAuthState())) closeModal();
    const entering = !document.querySelector('#portal-status.sk-view-modes') && dualPortal(getAuthState());
    syncPortalView(current);
    nav(); updatePortalChrome(); draw();
    if (entering && (current === 'central' || current === 'przybornik') &&
        window.matchMedia('(max-width:660px)').matches) focusPortalBar();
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


// Jedynym źródłem danych jest istniejący rejestr szkoleń.
function skDemoFrame(prefix) {
  return '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin:0 0 10px">' +
      '<strong style="color:#9d2032;font-size:14px">Podgląd Przybornika</strong>' +
      '<span style="font-size:13px;color:#495c65">Dostęp do narzędzi wymaga aktywnego konta instruktora.</span></div>' +
      '<iframe id="sk-kit-preview" title="Przybornik instruktora — podgląd na przykładowych danych" sandbox="allow-scripts" referrerpolicy="no-referrer" src="'+prefix+'przybornik-pokaz-09.html?v=20261231-kit1" style="display:block;width:100%;height:78vh;height:clamp(530px,78dvh,1130px);border:0;border-radius:14px;background:#f3f5f7"></iframe>';
}
function skViewKit(prefix) {
  const view=document.getElementById('view'),s=getAuthState();
  const pilot=skHasQr();
  if(!personalKit(s)){
    if(!view.querySelector('#sk-kit-preview')||view.querySelector('#sk-minikit'))view.innerHTML=skDemoFrame(prefix);
    return;
  }
  if(view.querySelector('#sk-minikit')?.resumeForKit?.())return;
  const who=s.profile.instructor_id, email=s.email;
  const root=document.createElement('section');
  root.id='sk-minikit';
  view.replaceChildren(root);

  let asked=0,mode='calendar',skin=skQrSkin,rows=[],ready=false,error=false,limit=false,chosen='';
  const looks=['Classic SKS','Hard Core','Tactical','Pink'];
  const currentUser=()=>{
    const now=getAuthState();
    return root.isConnected && current==='przybornik' && personalKit(now) &&
      now.email===email && now.profile?.instructor_id===who && now.isAdmin===s.isAdmin &&
      now.qrEnabled===s.qrEnabled;
  };
  const datePL=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  let today=datePL(),statPeriod='month',metricKey='courses';
  const zero=n=>String(n).padStart(2,'0');
  let year=+today.slice(0,4),month=+today.slice(5,7);
  const icons={"QrCode":'<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h4v4M14 19v3M21 13v2"/>',"CalendarDays":"<path d=\"M8 2v4\"/><path d=\"M16 2v4\"/><rect width=\"18\" height=\"18\" x=\"3\" y=\"4\" rx=\"2\"/><path d=\"M3 10h18\"/><path d=\"M8 14h.01\"/><path d=\"M12 14h.01\"/><path d=\"M16 14h.01\"/><path d=\"M8 18h.01\"/><path d=\"M12 18h.01\"/><path d=\"M16 18h.01\"/>","Palette":"<path d=\"M12 2a10 10 0 1 0 0 20c1.9 0 2.5-2 1.6-3.3-1.6-2.2.1-3.7 2-3.7H18c2.4 0 4-2 4-4.1C22 5.9 17.4 2 12 2Z\"/><circle fill=\"currentColor\" cx=\"6\" cy=\"12\" r=\".7\"/><circle cx=\"8\" cy=\"7.5\" r=\".7\"/><circle cx=\"13\" cy=\"6\" r=\".7\"/><circle cx=\"17.5\" cy=\"9.5\" r=\".7\"/>","Eye":"<path d=\"M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>","ChartColumn":"<path d=\"M3 3v16a2 2 0 0 0 2 2h16\"/><path d=\"M18 17V9\"/><path d=\"M13 17V5\"/><path d=\"M8 17v-3\"/>"};
  const icon=n=>'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[n]+'</svg>';
  const loc=d=>d.split('-').reverse().join('.');
  function btn(id,txt,cls='',active=null,label=''){
    return '<button type="button" class="'+cls+'" data-kit="'+id+'"'+(active===null?'':' aria-pressed="'+active+'"')+(label?' aria-label="'+mk(label)+'"':'')+'>'+txt+'</button>';
  }
  const total=a=>a.reduce((n,x)=>n+x.n,0);
  const timeMin=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5));
  const terms=r=>r.start?' · '+r.start+'–'+r.end:'';
  const displayRow=r=>'<li><time datetime="'+r.d+'">'+loc(r.d)+terms(r)+'</time><strong>'+mk(r.city)+'</strong><span>'+r.n+' os.</span>'+skQrAction(r.id)+'</li>';
    const monthNames=['Styczeń','Luty','Marzec','Kwiecień','Maj','Czerwiec','Lipiec','Sierpień','Wrzesień','Październik','Listopad','Grudzień'];
  const qty=n=>n.toLocaleString('pl-PL');
  const rangeTag=()=>String(year).padStart(4,'0')+'-'+zero(month);
  function partialNote(){
    return limit?'<p role="status" class="sk-cut">Wyświetlamy 200 najnowszych wpisów z rejestru. Wcześniejsze miesiące i podsumowania mogą być niepełne.</p>':'';
  }
  function inMonth(a){const prefix=rangeTag()+'-';return a.filter(x=>x.d.startsWith(prefix))}
  function periodNav(annual){
    const type=annual?'rok':'miesiąc',word=annual?String(year):monthNames[month-1]+' '+year;
    const last=annual?year===2199:year===2199&&month===12;
    const first=annual?year===1900:year===1900&&month===1;
    return '<div class="sk-monthbar">'+
     '<button type="button" class="sk-move" data-kit="prev" aria-label="Poprzedni '+type+'"'+(first?' disabled':'')+'>‹</button>'+
     '<h2 aria-live="polite">'+word+'</h2>'+
     '<button type="button" class="sk-move" data-kit="next" aria-label="Następny '+type+'"'+(last?' disabled':'')+'>›</button>'+
     btn('today',annual?'Ten rok':'Dzisiaj','sk-tag')+btn('refresh','Odśwież','sk-tag')+'</div>';
  }
  function statistics(){
    const annual=statPeriod==='year';
    const inYear=rows.filter(x=>x.d.startsWith(year+'-'));
    const selected=annual?inYear:inMonth(inYear);
    const dist=Array.from({length:12},()=>({courses:0,people:0}));
    for(const entry of inYear){
      const item=dist[Number(entry.d.slice(5,7))-1];item.courses++;item.people+=entry.n;
    }
    const previous=selected.filter(x=>x.d<today).length;
    const thisDay=selected.filter(x=>x.d===today).length;
    const declared=total(selected);
    const numDays=new Set(selected.map(x=>x.d)).size;
    const first=selected[0]?.d, last=selected.at(-1)?.d;
    const avg=selected.length?(declared/selected.length).toLocaleString('pl-PL',{minimumFractionDigits:1,maximumFractionDigits:1}):'—';
    const metric=(k,label,n,hint)=>'<div class="sk-num" data-sum="'+k+'"><small>'+label+'</small><b>'+n+'</b><span>'+hint+'</span></div>';
    const counts='<div class="sk-nums sk-counts">'+
      metric('courses','Szkolenia',qty(selected.length),'Wpisy w rejestrze')+
      metric('people','Zgłoszone osoby',qty(declared),'Suma zgłoszeń')+
      metric('days','Dni szkoleniowe',qty(numDays),'Różne daty')+
      metric('avg','Osób na szkolenie',avg,'Średnia zgłoszeń')+'</div>';
    const switcher='<div class="sk-row sk-period" aria-label="Zakres statystyk">'+
      btn('stat-month','Miesiąc','sk-tag',!annual)+btn('stat-year','Cały rok','sk-tag',annual)+'</div>';
    const peak=Math.max(1,...dist.map(x=>x[metricKey]));
    const barList=dist.map((m,i)=>{
      const v=m[metricKey], label=monthNames[i];
      return btn('open-month-'+(i+1),'<span>'+label+'</span><span class="sk-track"><i style="width:'+(v/peak*100).toFixed(3)+'%"></i></span><strong>'+qty(v)+'</strong>','sk-bar',!annual&&i+1===month,label+' '+year+' · '+(metricKey==='courses'?'Szkolenia':'Zgłoszone osoby')+' · '+v+' · Otwórz kalendarz');
    }).join('');
    const lead=inYear.length?'<p>Wybierz miesiąc na wykresie, aby otworzyć jego kalendarz.</p>':'<p>Brak wpisów w tym roku. Możesz zmienić rok lub dodać termin w kalendarzu.</p>';
    const bars='<section class="sk-block sk-bars"><h3>Rejestr miesięczny · '+year+'</h3>'+
      '<div class="sk-row">'+btn('by-courses','Szkolenia','sk-tag',metricKey==='courses')+
      btn('by-people','Zgłoszenia','sk-tag',metricKey==='people')+'</div>'+lead+barList+'</section>';
    const line=(t,n)=>'<div class="sk-line"><span>'+t+'</span><b>'+qty(n)+'</b></div>';
    const duration=selected.length&&selected.every(x=>x.start&&x.end)?selected.reduce((sum,x)=>sum+timeMin(x.end)-timeMin(x.start),0):0;
    const span=duration?'<div class="sk-line"><span>Planowany czas zajęć</span><b>'+Math.floor(duration/60)+' h '+zero(duration%60)+' min</b></div>':'';
    const dates=first?'<p>Terminy w tym okresie<br><strong>'+loc(first)+(first===last?'':' – '+loc(last))+'</strong></p>':'<p>Brak szkoleń w wybranym okresie.</p>';
    return switcher+periodNav(annual)+partialNote()+counts+
      '<div class="sk-pair">'+bars+'<section class="sk-block sk-status"><h3>Terminy · '+(annual?year:monthNames[month-1].toLowerCase()+' '+year)+'</h3>'+
      line('Przed dzisiejszą datą',previous)+line('Dzisiaj',thisDay)+line('Po dzisiejszej dacie',selected.length-previous-thisDay)+span+dates+
      '<p class="sk-caption">Zgłoszenia pochodzą z rejestru SKS. Ta sama osoba może być zgłoszona na kilka szkoleń. Termin w przeszłości nie potwierdza udziału ani ukończenia kursu.</p>'+
      btn('calendar','Otwórz kalendarz','sk-primary')+'</section></div>';
  }

  function calendar() {
    const first=new Date(year,month-1,1,12),days=new Date(year,month,0,12).getDate();
    const prefix=rangeTag()+'-',mRows=inMonth(rows),list=chosen?mRows.filter(x=>x.d===chosen):mRows;
    const time=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
    const firstUpcoming=rows.find(x=>x.d>today || x.d===today&&(!x.end||x.end>time));
    const upcoming=firstUpcoming?btn('nextDate','<small>Najbliższy termin</small><b>'+loc(firstUpcoming.d)+'</b><span>'+mk(firstUpcoming.city)+terms(firstUpcoming)+'</span>','sk-num'):'<div class="sk-num"><small>Najbliższy termin</small><b>—</b><span>Brak terminów od dziś</span></div>';
    let grid='Pn Wt Śr Cz Pt So Nd'.split(' ').map(d=>'<small>'+d+'</small>').join('')+'<span></span>'.repeat((first.getDay()+6)%7);
    for(let i=1;i<=days;i++){
      const d=prefix+zero(i),n=mRows.filter(x=>x.d===d).length,cl='sk-date'+(d===today?' sk-now':'');
      grid+=n?btn(d,'<b>'+i+'</b><i>'+n+'</i>',cl+' sk-has',chosen===d,loc(d)+' · liczba szkoleń '+n):'<span class="'+cl+'">'+i+'</span>';
    }
    return periodNav(false)+partialNote()+
      '<div class="sk-nums"><div class="sk-num"><small>Szkolenia w miesiącu</small><b>'+mRows.length+'</b><span>Wpisy w rejestrze SKS</span></div><div class="sk-num"><small>Zgłoszone osoby</small><b>'+total(mRows)+'</b><span>Suma z wpisów w miesiącu</span></div>'+upcoming+'</div>'+
      '<div class="sk-pair"><section class="sk-block"><div class="sk-grid">'+grid+'</div><p>Liczba przy dacie oznacza liczbę szkoleń.</p></section>'+
      '<section class="sk-block"><div class="sk-row"><h3>'+(chosen?loc(chosen):'Terminy w miesiącu')+'</h3>'+(chosen?btn('all','Cały miesiąc','sk-tag'):'')+'</div>'+
      (list.length?'<ul>'+list.map(displayRow).join('')+'</ul>':'<p>'+(rows.length?'W tym miesiącu nie ma wpisów.':'Twój rejestr jest jeszcze pusty.')+'</p>')+
      '<div class="sk-row">'+btn('courses','Moje szkolenia','sk-tag')+btn('addCourse','Dodaj szkolenie','sk-primary')+'</div></section></div>';
  }
  function drawLocal(focus=''){
    if(!currentUser())return;
    root.dataset.look=skin;
    today=datePL();
    const demo=mode==='demo';
    root.innerHTML='<style>#sk-minikit{--accent:#a41b37;--pale:#faeef1;--ink:#17212a;--paper:#fff;--line:#e1e6ea;--dim:#516474;--hero:#15232c;--veil:#fff;--pos:.34%;--img:url("assets/motywy.webp");--size:408%;color:var(--ink);font:500 14px/1.45 system-ui,sans-serif;container-type:inline-size} #sk-minikit[data-look="1"]{--accent:#f0d7b5;--pale:#43392e;--ink:#f7f5f2;--paper:#161618;--line:#3a3a3a;--dim:#cbcbcf;--hero:white;--veil:#080808;--pos:.6%;--img:url("assets/faktury.webp");--size:203.5%} #sk-minikit[data-look="2"]{--accent:#e7d0a6;--pale:#464d36;--ink:#fffdf1;--paper:#242d20;--line:#505945;--dim:#d6d9cd;--hero:white;--veil:#242b1a;--pos:99.4%;--img:url("assets/faktury.webp");--size:203.5%} #sk-minikit[data-look="3"]{--accent:#981659;--pale:#ffdfef;--ink:#4b1537;--paper:#fffafd;--line:#f4d0e2;--dim:#7d4761;--hero:#601537;--veil:#ffe3ed;--pos:99.66%} #sk-minikit *{box-sizing:border-box} #sk-minikit button{font:inherit;line-height:1.25;color:inherit;cursor:pointer;background:var(--paper);border:1px solid var(--line);border-radius:11px;margin:0;min-height:38px;letter-spacing:normal;text-transform:none;text-align:center;padding:8px 13px;transition:box-shadow .16s} #sk-minikit button:is(:hover,:focus-visible){box-shadow:0 0 0 2px var(--accent) inset} #sk-minikit .sk-row,#sk-minikit .sk-monthbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap} #sk-minikit .sk-view-switch{margin:0 0 12px} #sk-minikit .sk-view-switch button{min-height:44px;white-space:normal} #sk-minikit .sk-tag,#sk-minikit .sk-primary{display:inline-flex;align-items:center;justify-content:center;gap:6px;font-size:13px;font-weight:650} #sk-minikit .sk-tag[aria-pressed=true],#sk-minikit .sk-primary,#sk-minikit .sk-has[aria-pressed=true]{color:var(--paper);background:var(--accent);border-color:var(--accent)} #sk-minikit .sk-art{border-radius:17px 17px 0 0;background:linear-gradient(90deg,var(--veil) 0%,var(--veil) 24%,transparent 80%),var(--img) right var(--pos)/100% var(--size) no-repeat var(--veil);padding:26px 4%;color:var(--hero);min-height:140px} #sk-minikit .sk-art h1{font:800 clamp(20px,3.8cqw,35px)/1.12 system-ui;letter-spacing:-.034em;color:inherit;margin:7px 0;text-shadow:0 0 6px var(--veil)} #sk-minikit .sk-art small{letter-spacing:.13em;font-weight:800;font-size:10px} #sk-minikit .sk-art p{margin:0;font:500 14px/1.3 system-ui;color:inherit} #sk-minikit .sk-skins{border:1px solid var(--line);border-radius:0 0 16px 16px;background:var(--paper);padding:12px 16px} #sk-minikit .sk-skins i{width:12px;height:12px;border:1px solid #fff9;border-radius:50%;background:#a71932} #sk-minikit [data-kit=skin1] i{background:#121212} #sk-minikit [data-kit=skin2] i{background:#636947} #sk-minikit [data-kit=skin3] i{background:#ff62b3} #sk-minikit .sk-monthbar{margin:16px 0 10px;color:#192630} #sk-minikit .sk-move{font-size:23px;padding:2px 12px;color:var(--ink)} #sk-minikit [data-kit=today]{margin-left:auto;color:var(--ink)} #sk-minikit h2,#sk-minikit h3{margin:0;font:750 18px/1.25 system-ui;color:inherit;letter-spacing:-.03em} #sk-minikit h2{min-width:155px;text-align:center} #sk-minikit h2:first-letter{text-transform:uppercase} #sk-minikit .sk-nums,#sk-minikit .sk-pair{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:0 0 12px} #sk-minikit .sk-pair{grid-template-columns:repeat(2,minmax(0,1fr));align-items:start} #sk-minikit .sk-num,#sk-minikit .sk-block{display:block;color:var(--ink);background:var(--paper);border-radius:16px;border:1px solid var(--line);padding:16px;text-align:left;overflow-wrap:anywhere;line-height:1.4} #sk-minikit .sk-num{align-content:start} #sk-minikit .sk-num b{display:block;font:800 clamp(18px,3cqw,25px)/1.3 system-ui;letter-spacing:-.035em;margin:4px 0} #sk-minikit .sk-num small,#sk-minikit .sk-num span,#sk-minikit .sk-grid small,#sk-minikit .sk-block p{color:var(--dim);font-size:12px} #sk-minikit .sk-num small{font-weight:700} #sk-minikit .sk-num[data-kit] b{color:var(--accent)} #sk-minikit .sk-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));text-align:center;gap:4px} #sk-minikit .sk-grid small{margin-bottom:5px} #sk-minikit .sk-date{display:flex;align-items:center;justify-content:center;gap:2px;border-radius:9px;min-height:39px;padding:1px;font-size:13px} #sk-minikit .sk-has{background:var(--pale);color:var(--accent);border-color:transparent} #sk-minikit .sk-has i{font:700 10px/1 system-ui;align-self:start;margin-top:3px} #sk-minikit .sk-now{outline:1.5px solid var(--accent);outline-offset:-1px} #sk-minikit .sk-block p{margin:14px 0} #sk-minikit .sk-block ul{list-style:none;padding:0;margin:10px 0 16px;max-height:300px;overflow:auto} #sk-minikit .sk-block li{padding:12px 0;border-bottom:1px solid var(--line);display:grid;align-items:baseline;gap:6px 12px;grid-template-columns:1fr auto;font-size:13px} #sk-minikit .sk-block time{grid-column:span 2;color:var(--dim);font-size:12px} #sk-minikit p[role]{padding:12px;border-radius:12px;color:#42351f;background:#fff2d6} @container(max-width:750px){#sk-minikit .sk-pair{grid-template-columns:1fr}#sk-minikit .sk-grid{gap:3px}#sk-minikit .sk-num{padding:12px}#sk-minikit .sk-skins{padding:10px}} @container(max-width:530px){#sk-minikit .sk-nums{grid-template-columns:1fr 1fr;gap:6px}#sk-minikit .sk-nums>:last-child{grid-column:1/-1}#sk-minikit .sk-nums>:last-child b{display:inline-block;margin:0 8px}#sk-minikit .sk-skins{display:grid;grid-template-columns:1fr 1fr;gap:5px}#sk-minikit .sk-skins svg{display:none}#sk-minikit .sk-art{background-size:100% 100%,155% var(--size);background-position:0 0,87% var(--pos);padding:20px;min-height:114px}#sk-minikit .sk-art h1{max-width:60%}#sk-minikit .sk-art p{font-size:12px;max-width:63%}#sk-minikit .sk-view-switch button{flex:1;font-size:12px;padding:7px;min-height:47px}#sk-minikit .sk-tag,#sk-minikit .sk-primary{font-size:12px;padding:6px 9px}#sk-minikit .sk-block{padding:10px}#sk-minikit h2{min-width:116px;font-size:15px}#sk-minikit .sk-monthbar{gap:4px}#sk-minikit .sk-grid{gap:2px}#sk-minikit .sk-date{font-size:12px}#sk-minikit .sk-has i{font-size:8px}} #sk-minikit .sk-view-switch .sk-demo{margin-left:auto} #sk-minikit .sk-move{width:44px;min-height:44px;line-height:1;text-align:center;padding:0} #sk-minikit .sk-view-switch button,#sk-minikit .sk-skins .sk-tag,#sk-minikit .sk-period .sk-tag,#sk-minikit .sk-has{min-height:44px;touch-action:manipulation} #sk-minikit button:disabled{opacity:.42;cursor:default} #sk-minikit .sk-period{margin-top:16px} #sk-minikit .sk-period~.sk-monthbar{margin-top:10px} #sk-minikit .sk-counts{grid-template-columns:repeat(4,minmax(0,1fr))} #sk-minikit .sk-block h3{margin:0 0 12px;line-height:1.26} #sk-minikit .sk-block .sk-caption{margin-top:14px;padding-top:14px;border-top:1px solid var(--line);font-size:13px} #sk-minikit .sk-bar{width:100%;display:grid;grid-template-columns:86px minmax(0,1fr) minmax(42px,auto);align-items:center;gap:12px;border:1px solid transparent;padding:8px;min-height:44px;text-align:left;font-size:13px;font-weight:600;touch-action:manipulation} #sk-minikit .sk-track{display:block;background:var(--line);height:9px;overflow:hidden;border-radius:12px} #sk-minikit .sk-track i{height:100%;display:block;border-radius:12px;background:var(--accent)} #sk-minikit .sk-bar[aria-pressed=true]{border-color:var(--accent);background:var(--pale)} #sk-minikit .sk-bar strong{text-align:right;font-size:14px;font-variant-numeric:tabular-nums} #sk-minikit .sk-line{display:flex;align-items:center;justify-content:space-between;padding:15px 0 12px;font-size:14px;gap:9px;border-bottom:1px solid var(--line)} #sk-minikit .sk-line b{font-size:16px;white-space:nowrap;font-variant-numeric:tabular-nums} #sk-minikit .sk-status{grid-column:1;grid-row:1} #sk-minikit .sk-bars{grid-column:2;grid-row:1} #sk-minikit button.sk-num{line-height:1.4;text-align:left;padding:16px} #sk-minikit .sk-block li{grid-template-columns:minmax(0,1fr) auto;overflow-wrap:anywhere} #sk-minikit .sk-block li strong{font-size:14px} #sk-minikit .sk-block .sk-has{padding:2px;flex-direction:column;position:relative;gap:0;min-width:0} #sk-minikit .sk-has i{margin:2px 0 0;align-self:center;line-height:1.2;font-size:11px} #sk-minikit .sk-grid .sk-date{min-height:46px} #sk-minikit [data-kit=refresh]{min-height:42px} #sk-minikit .sk-view-switch .sk-tag,#sk-minikit .sk-period .sk-tag,#sk-minikit .sk-monthbar button:not(.sk-primary){color:var(--ink)} #sk-minikit .sk-tag[aria-pressed=true]{color:var(--paper)} #sk-minikit [data-kit]:focus-visible{outline:2px solid currentColor;outline-offset:-4px} #sk-minikit .sk-block p{line-height:1.5} @container(max-width:750px){   #sk-minikit .sk-counts{grid-template-columns:repeat(2,minmax(0,1fr))}   #sk-minikit .sk-counts .sk-num:last-child{grid-column:auto}   #sk-minikit .sk-counts .sk-num:last-child b{display:block;margin:4px 0}   #sk-minikit .sk-pair .sk-status,#sk-minikit .sk-pair .sk-bars{grid-column:auto;grid-row:auto}   #sk-minikit .sk-pair:has(.sk-bars){display:flex;flex-direction:column-reverse}   #sk-minikit .sk-status,#sk-minikit .sk-bars{width:100%} } @container(max-width:530px){   #sk-minikit .sk-view-switch{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}   #sk-minikit .sk-view-switch .sk-demo{grid-column:1/-1;width:100%;min-height:38px}   #sk-minikit .sk-view-switch .sk-tag{font-size:13px}   #sk-minikit .sk-monthbar{display:grid;grid-template-columns:44px minmax(0,1fr) 44px auto}   #sk-minikit .sk-monthbar h2{min-width:0}   #sk-minikit .sk-monthbar [data-kit=today]{min-height:44px}   #sk-minikit .sk-monthbar [data-kit=refresh]{grid-column:1/-1;min-height:40px}   #sk-minikit .sk-bar{grid-template-columns:75px minmax(0,1fr) minmax(40px,auto);gap:7px;padding:7px 5px}   #sk-minikit .sk-num button,#sk-minikit button.sk-num{padding:12px}   #sk-minikit .sk-has i{font-size:10px}   #sk-minikit .sk-num small,#sk-minikit .sk-num span{line-height:1.25}   #sk-minikit .sk-num span{display:block}   #sk-minikit .sk-nums:not(.sk-counts) .sk-num:last-child span{display:inline}   #sk-minikit .sk-line{font-size:13px} } </style>'+
      '<div class="sk-row sk-view-switch">'+btn('calendar',icon('CalendarDays')+' Kalendarz','sk-tag',mode==='calendar')+btn('stats',icon('ChartColumn')+' Statystyki','sk-tag',mode==='stats')+(pilot?btn('poll',icon('QrCode')+' Ankiety QR','sk-tag')+btn('results','Moje wyniki ankiet','sk-primary'): '')+btn('demo',icon('Eye')+' Pozostałe funkcje · podgląd','sk-tag sk-demo',demo)+'</div>'+
      (demo?skDemoFrame(prefix):'<div class="sk-art"><small>REJESTR SKS</small><h1>Przybornik instruktora</h1><p>Twoje szkolenia i zgłoszenia</p></div>'+
      '<div class="sk-row sk-skins">'+icon('Palette')+looks.map((n,i)=>btn('skin'+i,'<i></i>'+n,'sk-tag',skin===i)).join('')+'</div>'+
      (error?'<p role="alert">Nie udało się odczytać rejestru. '+btn('refresh','Spróbuj ponownie','sk-tag')+'</p>':ready?(mode==='stats'?statistics():calendar()):'<p role="status">Wczytuję Twoje szkolenia…</p>'));
    if(focus)root.querySelector('[data-kit="'+focus+'"]')?.focus({preventScroll:true});
  }
  async function loadRows(){
    const seq=++asked;
    ready=false;error=false;rows=[];limit=false;drawLocal();
    try{
      const full=typeof window.SKAuth.listKitCourses==='function';
      if(s.isAdmin && !full)throw Error();
      const data=full?await window.SKAuth.listKitCourses():await window.SKAuth.listMyCourses();
      if(!currentUser()||seq!==asked)return;
      if(!Array.isArray(data))throw Error();
      limit=!full&&data.length>=200;
      rows=(full?data:data.slice(0,200)).map(x=>{
        const d=String(x.training_date),n=Number(x.participant_count);
        if(!/^(?:19|20|21)\d\d-\d\d-\d\d$/.test(d)||new Date(d+'T12:00Z').toISOString().slice(0,10)!==d||!Number.isSafeInteger(n)||n<0)throw Error();
        const parse=t=>t==null?'':/^(?:[01]\d|2[0-3]):[0-5]\d(?::00(?:\.0+)?)?$/.test(t)?t.slice(0,5):null;
        const start=parse(x.starts),end=parse(x.ends);
        if(start===null||end===null||!!start!==!!end||start&&end<=start)throw Error();
        return {id:x.id,d,n,city:String(x.location_name||''),start,end};
      }).sort((a,b)=>a.d.localeCompare(b.d)||a.start.localeCompare(b.start)||a.city.localeCompare(b.city,'pl'));
      today=datePL();
      if(chosen&&!rows.some(x=>x.d===chosen))chosen='';
      ready=true;
    } catch {
      if(!currentUser()||seq!==asked)return;
      error=true;
    }
    if(mode!=='demo')drawLocal();
  }
  root.addEventListener('click',ev=>{
    const cmd=ev.target.closest('button[data-kit]')?.dataset.kit;
    if(!cmd||!currentUser())return;
    if(cmd==='results'&&skHasQr())return openMyQrResults();
    if(cmd==='poll'&&skHasQr()){skQrFocus='';return go('ankiety-qr')}
    if(cmd==='courses'||cmd==='addCourse')return go(cmd);
    if(cmd==='refresh')return loadRows();
    if(['demo','calendar','stats'].includes(cmd)){
      if(mode===cmd)return;
      const prev=mode;mode=cmd;
      if(prev==='demo')return loadRows();
    }else if(cmd.startsWith('skin')){skin=skQrSkin=+cmd.slice(-1)}
    else if(cmd==='stat-year'||cmd==='stat-month')statPeriod=cmd.slice(5);
    else if(cmd==='by-people'||cmd==='by-courses')metricKey=cmd.slice(3);
    else if(/^open-month-(?:[1-9]|1[012])$/.test(cmd)){
      month=Number(cmd.slice(11));chosen='';mode='calendar';statPeriod='month';
      drawLocal('calendar');
      root.querySelector('.sk-monthbar')?.scrollIntoView?.({block:'nearest'});
      return;
    }else if(cmd==='prev'||cmd==='next'){
      const step=mode==='stats'&&statPeriod==='year'?12:1;
      const d=new Date(year,month-1+(cmd==='prev'?-step:step),1,12);
      if(d.getFullYear()<1900||d.getFullYear()>2199)return;
      year=d.getFullYear();month=d.getMonth()+1;chosen='';
    }else if(cmd==='today'||cmd==='nextDate'){
      const t=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
      today=datePL();
      const d=cmd==='today'?today:rows.find(x=>x.d>today||x.d===today&&(!x.end||x.end>t))?.d;
      if(!d)return;
      year=+d.slice(0,4);month=+d.slice(5,7);chosen=cmd==='today'?'':d;
    }else if(cmd==='all')chosen='';
    else if(/^\d{4}-\d\d-\d\d$/.test(cmd))chosen=chosen===cmd?'':cmd;
    drawLocal(cmd==='all'?'today':cmd);
  });
  root.resumeForKit=()=>{
    if(!currentUser())return false;
    if(mode!=='demo')loadRows();
    return true;
  };
  loadRows();
}
