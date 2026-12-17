import { makeArtwork, makeCertificatePdf } from './certyfikat-dokument.js?v=20261217-2';

const bar = document.getElementById('sk-certificate-template').content.firstElementChild.cloneNode(true);
const issuer = bar.querySelector('[data-certificate-issuer]');
const number = bar.querySelector('[data-certificate-number]');
const status = bar.querySelector('[role="status"]');
const buttons = Array.from(bar.querySelectorAll('[data-certificate-language]'));
let shown = null;
let pending = null;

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
  buttons.forEach(button => { button.disabled = !shown || pending === shown; });
}
function artworkFor(owner, button) {
  const language = button.dataset.certificateLanguage;
  if (!owner.artwork.has(language)) {
    const task = makeArtwork(language, owner).then(image => {
      if (stillCurrent(owner)) button.querySelector('img').src = image;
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
  pending = owner;
  updateButtons();
  status.textContent = 'Przygotowywanie PDF…';
  try {
    const verified = instructor(await window.SKAuth.refresh());
    if (!sameInstructor(verified, owner) || !stillCurrent(owner)) return;
    const image = await artworkFor(owner, button);
    const pdf = await makeCertificatePdf(language, verified, image);
    if (!stillCurrent(owner)) return;
    const url = URL.createObjectURL(pdf);
    const link = document.createElement('a');
    link.href = url;
    link.download = (language === 'pl' ? 'Certyfikat_SKS_PL_' : 'Certificate_PBCS_EN_') + owner.id.replace(/[^\w-]/g, '_') + '.pdf';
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
window.addEventListener('pageshow', sync);
sync();
