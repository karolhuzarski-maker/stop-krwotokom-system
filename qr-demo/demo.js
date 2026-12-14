'use strict';
// This page only illustrates the result of a scan. It never accepts identity or status from a URL.
(() => {
  const ui = id => document.getElementById(id);
  const copy = {
    pl: {
      title: 'Przykładowa weryfikacja instruktora', kicker: 'WZÓR LEGITYMACJI', heading: 'Weryfikacja instruktora',
      active: 'Uprawnienia aktywne', inactive: 'Uprawnienia nieaktywne',
      number: 'Numer instruktora', until: 'Licencja ważna do', date: '31.12.2030',
      help: 'To przykład z fikcyjnymi danymi. Aby potwierdzić uprawnienia instruktora, zeskanuj kod QR z jego legitymacji.',
      showInactive: 'Pokaż przykład nieaktywnych uprawnień', showActive: 'Pokaż przykład aktywnych uprawnień',
      back: 'Wróć do wzorów legitymacji', switchTo: 'English'
    },
    en: {
      title: 'Sample instructor check', kicker: 'SAMPLE INSTRUCTOR ID', heading: 'Instructor verification',
      active: 'Active instructor', inactive: 'Inactive licence',
      number: 'Instructor ID', until: 'Valid until', date: '31 Dec 2030',
      help: 'This example uses fictional details. To verify an instructor’s licence, scan the QR code on their own card.',
      showInactive: 'View an inactive licence example', showActive: 'View an active licence example',
      back: 'Back to sample ID cards', switchTo: 'Polski'
    }
  };
  const preferred = /^pl\b/i.test(navigator.language || 'pl') ? 'pl' : 'en';
  let lang = ['#pl', '#en'].includes(location.hash) ? location.hash.slice(1) : preferred;
  let active = true;
  function show() {
    const t = copy[lang];
    const other = lang === 'pl' ? 'en' : 'pl';
    document.documentElement.lang = lang;
    document.title = t.title + ' | STOP KRWOTOKOM SYSTEM';
    ui('language').lang = other;
    ui('language').textContent = other.toUpperCase();
    ui('language').setAttribute('aria-label', t.switchTo);
    for (const id of ['heading','kicker','help','back']) ui(id).textContent = t[id];
    ui('card').dataset.status = active ? 'active' : 'inactive';
    ui('status').textContent = active ? t.active : t.inactive;
    ui('icon').textContent = active ? '✓' : '×';
    ui('id-label').textContent = t.number;
    ui('expiry-row').hidden = !active;
    ui('expiry-label').textContent = t.until;
    document.querySelector('time').textContent = t.date;
    ui('alternate').textContent = active ? t.showInactive : t.showActive;
  }
  ui('language').onclick = () => { lang = lang === 'pl' ? 'en' : 'pl'; show(); };
  ui('alternate').onclick = () => { active = !active; show(); };
  show();
  ui('language').hidden = ui('alternate').hidden = false;
})();
