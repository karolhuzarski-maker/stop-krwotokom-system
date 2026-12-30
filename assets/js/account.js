(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.hash.slice(1));
  const queryParams = new URLSearchParams(location.search);
  const activationKey = 'sks-pending-password';
  let activation = ['invite', 'recovery'].includes(params.get('type')) ||
    ['invite', 'recovery'].includes(queryParams.get('type'));
  // Store only the invite intent, never authentication tokens.
  // Supabase removes callback credentials from the URL during session initialization.
  try {
    const savedAt = Number(sessionStorage.getItem(activationKey) || 0);
    if (savedAt && Date.now() - savedAt < 30 * 60 * 1000) activation = true;
    else sessionStorage.removeItem(activationKey);
    if (activation) sessionStorage.setItem(activationKey, String(Date.now()));
  } catch (_) {}
  const failedLink = Boolean(params.get('error') || queryParams.get('error'));
  function clearActivation() {
    activation = false;
    try { sessionStorage.removeItem(activationKey); } catch (_) {}
  }
  const auth = window.SKAuth;
  let busy = false, token = '', captcha;
  const reveal = Array.from(document.querySelectorAll('.account-card .account-eye'));
  function visibility(button, show) {
    const field = $(button.getAttribute('aria-controls'));
    field.type = show ? 'text' : 'password';
    const action = show ? 'Ukryj' : 'Pokaż';
    button.querySelector('span').textContent = action;
    button.setAttribute('aria-label', action + ' ' + button.dataset.subject);
  }
  function mask() { reveal.forEach(button => visibility(button, false)); }
  reveal.forEach(button => {
    const field = $(button.getAttribute('aria-controls'));
    visibility(button, false);
    button.hidden = false;
    button.addEventListener('click', () => {
      if (!busy) visibility(button, field.type === 'password');
    });
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) mask(); });
  window.addEventListener('pagehide', mask);
  $('password-form').addEventListener('reset', mask);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') mask(); });
  function message(text) { $('account-message').textContent = text; }
  const resetButton = $('reset-password');
  const loginEmail = $('account-login-email');
  const resetLabel = resetButton.textContent;
  const resetKey = 'sks-reset-waits';
  const waits = new Map();
  const loginPrompt = 'Zaloguj się adresem e-mail wskazanym w zaproszeniu.';
  const resetInterval = 60; // Minimum interval between recovery emails, in seconds.
  let resetTimer, resetUntil = 0, resetNotice = '';
  // Keep the deadline across reloads in this tab, without saving the email address.
  try {
    for (const [id, until] of JSON.parse(sessionStorage.getItem(resetKey) || '[]')) {
      if (typeof id === 'string' && Number.isSafeInteger(until) && until > Date.now() &&
          until - Date.now() <= 86400000) waits.set(id, until);
    }
    if (!waits.size) sessionStorage.removeItem(resetKey);
  } catch (_) {}
  async function resetId(email) {
    const address = email.trim().toLowerCase();
    try {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(address));
      return btoa(String.fromCharCode(...new Uint8Array(digest)));
    } catch (_) { return 'memory:' + address; }
  }
  function saveWaits() {
    for (const [id, until] of waits) if (until <= Date.now()) waits.delete(id);
    try {
      const saved = [...waits].filter(([id]) => !id.startsWith('memory:'));
      if (saved.length) sessionStorage.setItem(resetKey, JSON.stringify(saved));
      else sessionStorage.removeItem(resetKey);
    } catch (_) {}
  }
  function buttons() {
    const disabled = busy || (auth.needsCaptcha() && !token);
    $('sign-in-submit').disabled = disabled;
    resetButton.disabled = disabled || resetUntil > Date.now();
  }
  // A background tab can miss ticks. Recalculate from the deadline each time.
  function tickReset() {
    clearTimeout(resetTimer);
    const ms = resetUntil - Date.now();
    resetButton.toggleAttribute('data-wait', ms > 0);
    if (ms > 0) {
      resetButton.textContent = 'Wyślij link ponownie za ' + Math.ceil(ms / 1000) + ' s';
      resetTimer = setTimeout(tickReset, ms % 1000 || 1000);
    } else {
      resetButton.textContent = resetUntil ? 'Wyślij link ponownie' : resetLabel;
      if (resetUntil) {
        saveWaits();
        if (resetNotice && $('account-message').textContent === resetNotice) {
          resetNotice = 'Możesz już ponownie wysłać link do zmiany hasła.';
          message(resetNotice);
        }
      }
    }
    buttons();
  }
  async function syncReset() {
    const email = loginEmail.value;
    const id = email && waits.size ? await resetId(email) : null;
    if (email !== loginEmail.value) return;
    const until = email ? waits.get(id) || 0 : Math.max(0, ...waits.values());
    if (resetNotice && resetUntil !== until && $('account-message').textContent === resetNotice) {
      resetNotice = '';
      message(loginPrompt);
    }
    resetUntil = until;
    tickReset();
  }
  loginEmail.addEventListener('input', syncReset);
  window.addEventListener('pageshow', syncReset);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tickReset(); });
  function renderState(state) {
    mask();
    const isUser = ['active', 'blocked'].includes(state.mode);
    $('account-connected').hidden = !isUser;
    $('account-email').textContent = state.email;
    $('login-form').hidden = isUser || state.mode === 'disabled' || state.mode === 'unavailable';
    $('password-form').hidden = true;
    $('open-password-form').hidden = !isUser || activation;
    if (state.mode === 'unavailable') message('Nie można teraz potwierdzić uprawnień. Spróbuj ponownie później.');
    if (state.mode === 'guest' && !failedLink) message(activation ?
      'Nie udało się jeszcze potwierdzić zaproszenia. Jeżeli formularz ustawienia hasła się nie pojawi, otwórz ponownie link z e-maila.' :
      loginPrompt);
    if (isUser && activation) {
      $('password-form').hidden = false;
      message('Potwierdzono adres. Ustaw własne hasło do konta.');
    } else if (isUser) {
      message(state.mode === 'active' ? 'Dostęp do konta jest aktywny.' : 'Dostęp wymaga aktywacji lub odnowienia przez organizatora.');
    }
  }
  $('login-form').addEventListener('submit', async event => {
    event.preventDefault();
    mask();
    if (busy || !event.currentTarget.reportValidity() || (auth.needsCaptcha() && !token)) return;
    busy = true; buttons(); message('Logowanie…');
    try {
      const state = await auth.signIn($('account-login-email').value, $('account-login-password').value, token);
      if (state.mode === 'unavailable') throw new Error('Nie można teraz potwierdzić uprawnień. Spróbuj ponownie później.');
      if (state.mode === 'guest') throw new Error('Nie udało się potwierdzić konta. Spróbuj ponownie.');
      renderState(state);
    } catch (error) { message(error.message); }
    finally { $('account-login-password').value = ''; busy = false; if (captcha) captcha.reset(); buttons(); }
  });
  $('password-form').addEventListener('submit', async event => {
    event.preventDefault();
    mask();
    if (busy || !event.currentTarget.reportValidity()) return;
    if ($('account-new-password').value !== $('account-repeat-password').value) { message('Hasła muszą być jednakowe.'); return; }
    busy = true; $('set-password-submit').disabled = true;
    try {
      await auth.setPassword($('account-new-password').value);
      clearActivation();
      $('password-form').reset();
      renderState(auth.getState());
      history.replaceState(null, '', location.pathname);
      message('Hasło zostało zapisane. Możesz przejść do portalu.');
    } catch (error) { message(error.message); }
    finally { busy = false; $('set-password-submit').disabled = false; }
  });
  resetButton.addEventListener('click', async () => {
    mask();
    if (busy || !loginEmail.reportValidity() || (auth.needsCaptcha() && !token)) return;
    const email = loginEmail.value;
    busy = true; loginEmail.readOnly = true; buttons();
    try {
      const id = await resetId(email);
      if (waits.get(id) > Date.now()) { resetUntil = waits.get(id); return; }
      message('Wysyłanie linku…');
      let seconds = resetInterval;
      try {
        await auth.resetPassword(email, token);
        resetNotice = 'Jeśli ten adres jest przypisany do konta, otrzymasz link do zmiany hasła. Sprawdź też folder Spam.';
      } catch (error) {
        if (!error.retryAfterSeconds) { message(error.message); return; }
        seconds = error.retryAfterSeconds;
        resetNotice = error.message;
      }
      message(resetNotice);
      resetUntil = Date.now() + seconds * 1000;
      waits.set(id, resetUntil);
      saveWaits();
    } finally {
      busy = false; loginEmail.readOnly = false; if (captcha) captcha.reset(); tickReset();
    }
  });
  $('open-password-form').addEventListener('click', () => {
    $('open-password-form').hidden = true;
    $('password-form').hidden = false;
    message('Ustaw nowe hasło do swojego konta.');
    $('account-new-password').focus();
  });
  $('account-sign-out').addEventListener('click', async () => {
    try { clearActivation(); renderState(await auth.signOut()); message('Wylogowano.'); }
    catch (error) { message(error.message); }
  });
  // On a confirmation redirect the session can arrive after the first render.
  window.addEventListener('sk:access', event => {
    if (event.detail) renderState(event.detail);
  });
  (async () => {
    try {
      const state = await auth.init();
      if (state.mode === 'disabled') { message('Logowanie zostanie udostępnione po uruchomieniu kont instruktorskich.'); return; }
      if (failedLink) { message('Link wygasł lub jest nieprawidłowy. Poproś organizatora o nowe zaproszenie.'); }
      renderState(state);
      if (auth.needsCaptcha()) captcha = await auth.mountCaptcha($('account-captcha'), value => { token = value; buttons(); });
      await syncReset();
    } catch (error) { $('login-form').hidden = true; $('password-form').hidden = true; message(error.message); }
  })();
})();
