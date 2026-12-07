(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const invitation = window.location.hash.slice(1);
  const config = window.SK_PORTAL_CONFIG;
  const codeForm = byId('exam-code-form');
  const codeInput = byId('exam-code');
  const intro = byId('exam-intro');
  const start = byId('exam-start');
  const exam = byId('exam-form');
  const questions = byId('exam-questions');
  const submit = byId('exam-submit');
  const retryResult = byId('exam-retry-result');
  const saveStatus = byId('exam-save-status');
  const result = byId('exam-result');
  let code = '';
  let answers = {};
  let clock = null;
  let expiresAt = 0;
  let ending = false;
  let queue = Promise.resolve();
  let savesPending = 0;

  function showMessage(message) {
    const notice = byId('exam-message');
    notice.textContent = message;
    notice.hidden = !message;
  }

  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(invitation)) {
    showMessage('Otwórz indywidualny link przesłany po wpłacie.');
    return;
  }
  if (!config?.supabaseUrl) {
    showMessage('Test jest chwilowo niedostępny. Skontaktuj się z organizatorem.');
    return;
  }

  const endpoint = new URL('/functions/v1/sks-autoryzacja/test', config.supabaseUrl);

  async function request(action, draft = {}) {
    const response = await fetch(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: invitation, code, action, answers: draft }),
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error('test_request_failed');
    return await response.json();
  }

  function updateProgress() {
    byId('exam-answered').textContent = `${Object.keys(answers).length}/30`;
  }

  function renderQuestions(items) {
    const list = document.createDocumentFragment();
    items.forEach((question, index) => {
      const field = document.createElement('fieldset');
      const title = document.createElement('legend');
      title.textContent = `${index + 1}. ${question.prompt}`;
      field.append(title);
      question.choices.forEach((choice, position) => {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = `question-${question.id}`;
        input.value = String(position + 1);
        input.checked = answers[question.id] === position + 1;
        input.addEventListener('change', () => {
          if (ending || performance.now() >= expiresAt) return;
          answers[question.id] = Number(input.value);
          updateProgress();
          saveAnswers();
        });
        const caption = document.createElement('span');
        caption.textContent = choice;
        label.append(input, caption);
        field.append(label);
      });
      list.append(field);
    });
    questions.replaceChildren(list);
  }

  function setExamDisabled(disabled) {
    submit.disabled = disabled;
    for (const field of questions.querySelectorAll('fieldset')) field.disabled = disabled;
  }

  function tick() {
    const seconds = Math.max(0, Math.ceil((expiresAt - performance.now()) / 1000));
    byId('exam-clock').textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    if (seconds === 0 && !ending && retryResult.hidden) finishExam('open');
  }

  function showState(state) {
    if (state.status === 'invalid' || state.status === 'locked') {
      clearInterval(clock);
      code = '';
      codeForm.hidden = false;
      intro.hidden = true;
      exam.hidden = true;
      showMessage(state.status === 'locked' ? 'Zbyt wiele prób wpisania kodu. Spróbuj ponownie za 15 minut.' : 'Sprawdź indywidualny link i kod w wiadomości e-mail.');
      return;
    }
    if (state.status === 'unavailable') {
      showMessage('Test jest chwilowo niedostępny. Skontaktuj się z organizatorem.');
      return;
    }
    codeForm.hidden = true;

    if (state.status === 'ready') {
      showMessage('');
      intro.hidden = false;
      start.focus();
    } else if (state.status === 'active') {
      const firstView = exam.hidden;
      if (firstView) {
        answers = state.answers;
        renderQuestions(state.questions);
        updateProgress();
        showMessage('');
        intro.hidden = true;
        exam.hidden = false;
      }
      expiresAt = performance.now() + Date.parse(state.deadline) - Date.parse(state.server_time);
      clearInterval(clock);
      clock = setInterval(tick, 250);
      tick();
    } else if (state.status === 'finished') {
      clearInterval(clock);
      code = '';
      codeInput.value = '';
      showMessage('');
      intro.hidden = true;
      exam.hidden = true;
      result.hidden = false;
      const title = byId('exam-result-title');
      title.textContent = state.passed ? 'Test zaliczony' : 'Test niezaliczony';
      byId('exam-result-score').textContent = `Wynik ${state.score}/${state.total} (próg 21/30).`;
      byId('exam-result-note').textContent = state.passed ? 'Wynik zapisaliśmy przy Twoim zgłoszeniu. Organizator zweryfikuje je przed nadaniem uprawnień.' : 'Wynik zapisaliśmy przy Twoim zgłoszeniu.';
      title.focus();
    }
  }

  async function enter(action, button) {
    button.disabled = true;
    showMessage('');
    try { showState(await request(action)); }
    catch { showMessage('Nie udało się połączyć. Spróbuj ponownie.'); }
    finally { button.disabled = false; }
  }

  function saveAnswers() {
    const draft = { ...answers };
    savesPending += 1;
    saveStatus.textContent = 'Zapisuję odpowiedzi…';
    queue = queue.then(async () => {
      try {
        if (exam.hidden) return;
        showState(await request('save', draft));
        if (savesPending === 1) saveStatus.textContent = 'Odpowiedzi zapisane.';
      } catch {
        if (savesPending === 1) saveStatus.textContent = 'Zapis się nie udał. Kolejna zmiana lub wysłanie testu ponowi zapis.';
      } finally {
        savesPending -= 1;
      }
    });
  }

  function finishExam(action) {
    if (ending) return;
    ending = true;
    retryResult.hidden = true;
    setExamDisabled(true);
    saveStatus.textContent = action === 'submit' ? 'Wysyłam test…' : 'Sprawdzam wynik…';
    queue = queue.then(async () => {
      try {
        if (exam.hidden) return;
        showState(await request(action, answers));
        saveStatus.textContent = '';
      } catch {
        saveStatus.textContent = 'Nie udało się połączyć. Spróbuj ponownie.';
        retryResult.hidden = performance.now() < expiresAt;
      } finally {
        ending = false;
        if (!exam.hidden) setExamDisabled(performance.now() >= expiresAt);
      }
    });
  }

  codeForm.addEventListener('submit', event => {
    event.preventDefault();
    code = codeInput.value.trim();
    enter('open', codeForm.querySelector('button'));
  });
  start.addEventListener('click', () => enter('start', start));
  exam.addEventListener('submit', event => {
    event.preventDefault();
    finishExam('submit');
  });
  retryResult.addEventListener('click', () => finishExam('open'));
  codeForm.hidden = false;
})();
