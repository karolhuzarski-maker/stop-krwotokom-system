import { makeArtwork, makeCertificatePdf } from './certyfikat-dokument.js?v=20261227-druk2';

const bar = document.getElementById('sk-certificate-template').content.firstElementChild.cloneNode(true);
const issuer = bar.querySelector('[data-certificate-issuer]');
const number = bar.querySelector('[data-certificate-number]');
const status = bar.querySelector('[role="status"]');
const buttons = Array.from(bar.querySelectorAll('[data-certificate-language]'));
let shown = null;
let pending = null;
const entry = bar.querySelector('.sk-cert-entry');
const person = entry.querySelector('[data-sk-person]');
const date = entry.querySelector('[data-sk-date]');
let previewTimer, revision = 0;

function readEntry(language, report = false) {
  if (!entry.open) return null;
  const name = person.value.normalize('NFC').trim().replace(/\s+/gu, ' ');
  person.setCustomValidity(!/\p{L}/u.test(name) ? 'Wpisz imię i nazwisko uczestnika.' :
    name.length > 160 ? 'Wpisz maksymalnie 160 znaków. Dane nie zostały skrócone.' : '');
  if (!person.validity.valid || !date.validity.valid || !date.valueAsDate) {
    if (report) (person.validity.valid ? date : person).reportValidity();
    return null;
  }
  const [year,month,day] = date.value.split('-');
  const months = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
  return { name, date:language === 'pl' ? [day,month,year].join('.') : [day,months[Number(month)-1],year].join(' ') };
}

function clearEntry() {
  revision++;
  clearTimeout(previewTimer);
  person.value = '';
  person.style.removeProperty('height');
  person.setCustomValidity('');
  date.value = '';
  entry.open = false;
}

function refreshEntry() {
  if (!entry.open) clearEntry();
  else {
    person.style.height = 'auto';
    person.style.height = Math.max(44, person.scrollHeight + 2) + 'px';
  }
  const version = ++revision;
  const owner = shown;
  clearTimeout(previewTimer);
  if (!owner) return;
  status.textContent = '';
  for (const button of buttons) {
    const lang = button.dataset.certificateLanguage;
    const label = entry.open ? 'Imienny PDF' : 'Pobierz PDF';
    button.querySelector('[data-sk-action]').textContent = label;
    button.setAttribute('aria-label', (entry.open ? 'Pobierz imienny PDF' : label) + ' (' + lang.toUpperCase() + ')');
    // Do not leave a previous participant in either preview while editing.
    const img = button.querySelector('img');
    img.removeAttribute('src');
    artworkFor(owner, button).then(src => {
      if (version === revision && stillCurrent(owner) && !img.hasAttribute('src')) img.src = src;
    }).catch(() => {});
  }
  if (!readEntry('pl')) return;
  previewTimer = setTimeout(() => {
    buttons.forEach(async button => {
      const language = button.dataset.certificateLanguage;
      const data = readEntry(language);
      if (!data || version !== revision || !stillCurrent(owner)) return;
      try {
        const src = await makeArtwork(language, owner, data);
        if (version === revision && stillCurrent(owner)) button.querySelector('img').src = src;
      } catch {
        if (version === revision && stillCurrent(owner)) status.textContent = 'Nie udało się przygotować podglądu.';
      }
    });
  }, 250);
}
entry.addEventListener('toggle', refreshEntry);
entry.addEventListener('input', refreshEntry);
window.addEventListener('resize', () => {
  if (entry.open && shown) {
    person.style.height = 'auto';
    person.style.height = Math.max(44, person.scrollHeight + 2) + 'px';
  }
});
window.addEventListener('pagehide', () => {
  clearEntry();
  buttons.forEach(b => b.querySelector('img').removeAttribute('src'));
});


function instructor(state) {
  const profile = state?.profile;
  if (state?.mode !== 'active' || !profile?.instructor_id?.trim() || !profile.display_name?.trim()) return null;
  return { id: profile.instructor_id.trim(), name: profile.display_name.trim() };
}
function sameInstructor(a, b) {
  return a && b && a.id === b.id && a.name === b.name;
}
function stillCurrent(owner) {
  return owner === shown && bar.isConnected && !document.body.classList.contains('guest-mode') &&
    sameInstructor(owner, instructor(window.SKAuth?.getState()));
}
function updateButtons() {
  person.disabled = date.disabled = !shown || pending === shown;
  buttons.forEach(button => { button.disabled = !shown || pending === shown; });
}
function artworkFor(owner, button) {
  const language = button.dataset.certificateLanguage;
  if (!owner.artwork.has(language)) {
    const task = makeArtwork(language, owner).then(image => {
      if (stillCurrent(owner) && !button.querySelector('img').hasAttribute('src')) button.querySelector('img').src = image;
      return image;
    }).catch(error => {
      owner.artwork.delete(language);
      throw error;
    });
    owner.artwork.set(language, task);
  }
  return owner.artwork.get(language);
}
function sync() {
  const state = window.SKAuth?.getState();
  const library = document.getElementById('sk-material-library');
  const open = state?.mode === 'active' && !!library && !document.body.classList.contains('guest-mode');
  if (open && bar.nextElementSibling !== library) library.before(bar);
  if (!open) bar.remove();
  const next = open ? instructor(state) : null;
  bar.hidden = !open;
  if (sameInstructor(shown, next)) return;
  clearEntry();
  shown = null;
  pending = null;
  buttons.forEach(button => button.querySelector('img').removeAttribute('src'));
  issuer.textContent = next?.name || '';
  number.textContent = next?.id || '';
  status.textContent = open && !next ? 'Do wystawienia certyfikatu potrzebne są pełne dane instruktora w Centrali SKS.' : '';
  if (next) {
    const owner = { ...next, artwork: new Map() };
    shown = owner;
    buttons.forEach(button => {
      artworkFor(owner, button).catch(() => {
        if (stillCurrent(owner) && !pending) status.textContent = 'Nie udało się załadować podglądu. Kliknij certyfikat, aby spróbować ponownie.';
      });
    });
  }
  updateButtons();
}

async function download(button) {
  const owner = shown;
  if (!owner || pending === owner || !stillCurrent(owner)) return;
  const language = button.dataset.certificateLanguage;
  const participant = readEntry(language, true);
  if (entry.open && !participant) return;
  const version = revision;
  pending = owner;
  updateButtons();
  status.textContent = 'Przygotowywanie PDF…';
  try {
    const verified = instructor(await window.SKAuth.refresh());
    if (!sameInstructor(verified, owner) || !stillCurrent(owner)) return;
    const image = participant ? await makeArtwork(language, verified, participant) : await artworkFor(owner, button);
    const pdf = await makeCertificatePdf(language, verified, image, !!participant);
    if (!stillCurrent(owner) || version !== revision || entry.open !== !!participant) return;
    const url = URL.createObjectURL(pdf);
    const link = document.createElement('a');
    link.href = url;
    link.download = (language === 'pl' ? 'Certyfikat_SKS_PL_' : 'Certificate_PBCS_EN_') + owner.id.replace(/[^\w-]/g, '_') + (participant ? '_imienny' : '') + '.pdf';
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    status.textContent = 'PDF jest gotowy do pobrania.';
  } catch {
    if (stillCurrent(owner)) status.textContent = 'Nie udało się pobrać certyfikatu. Spróbuj ponownie.';
  } finally {
    if (pending === owner) {
      pending = null;
      updateButtons();
    }
  }
}

buttons.forEach(button => button.addEventListener('click', () => download(button)));
window.addEventListener('sk:materials', sync);
window.addEventListener('sk:access', sync);
window.addEventListener('hashchange', sync);
window.addEventListener('pageshow', e => { sync(); if (e.persisted) refreshEntry(); });
sync();
