(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  // Keep the address available even when the invitation is missing or expired.
  const copyEmail = byId('exam-copy');
  copyEmail.hidden = false;
  copyEmail.addEventListener('click', async () => {
    const email = byId('exam-email').textContent.trim();
    const status = byId('exam-copy-status');
    try {
      await navigator.clipboard.writeText(email);
      status.textContent = 'Skopiowano adres e-mail.';
    } catch {
      status.textContent = 'Zaznacz adres i skopiuj go ręcznie.';
    }
  });

  const pilot = window.location.hash.startsWith('#pilot-');
  let pilotAccessLost = false;
  const invitation = window.location.hash.slice(pilot ? 7 : 1);
  const config = window.SK_PORTAL_CONFIG;
  const codeForm = byId('exam-code-form');
  const codeInput = byId('exam-code');
  const intro = byId('exam-intro');
  const start = byId('exam-start');
  const candidateBox = byId('exam-candidate');
  const firstName = byId('candidate-first');
  const lastName = byId('candidate-last');
  const candidateError = byId('candidate-error');
  function resetCandidate() {
    candidateBox.hidden = true;
    firstName.value = lastName.value = '';
    clearCandidateError();
  }
  function clearCandidateError() {
    candidateError.hidden = true;
    candidateError.textContent = '';
    for (const field of [firstName, lastName]) field.removeAttribute('aria-invalid');
  }
  function nameError(message, field) {
    candidateError.textContent = message;
    candidateError.hidden = false;
    field.setAttribute('aria-invalid', 'true');
    field.focus();
  }
  for (const field of [firstName, lastName]) field.addEventListener('input', clearCandidateError);
  function readCandidate() {
    for (const field of [firstName, lastName]) {
      const value = field.value.normalize('NFC').trim().replace(/\s+/gu, ' ');
      field.value = value;
      if (!value) {
        nameError(field === firstName ? 'Wpisz swoje imię.' : 'Wpisz swoje nazwisko.', field);
        return;
      }
      if (value.length > 80 || !/^\p{L}[\p{L}\p{M} .'\u2019\u02bc\u2010\u2011-]*$/u.test(value)
        || /[.'\u2019\u2010\u2011-]{2,}/u.test(value) || /['\u2019\u2010\u2011-]$/u.test(value)) {
        nameError('Sprawdź dane. Dozwolone są litery, spacje, łączniki, kropki i apostrofy.', field);
        return;
      }
    }
    if (firstName.value.length + lastName.value.length > 159) {
      nameError('Imię i nazwisko razem ze spacją mogą mieć do 160 znaków.', lastName);
      return;
    }
    return { first: firstName.value, last: lastName.value };
  }
  const exam = byId('exam-form');
  const questions = byId('exam-questions');
  const submit = byId('exam-submit');
  const retryResult = byId('exam-retry-result');
  const saveStatus = byId('exam-save-status');
  const result = byId('exam-result');
  const prep = byId('exam-prep');
  const content = byId('prep-content');
  const passedStudy = byId('passed-study');
  passedStudy?.addEventListener('click', () => {
    prep.hidden = !prep.hidden;
    passedStudy.setAttribute('aria-expanded', String(!prep.hidden));
    passedStudy.textContent = prep.hidden ? 'Pokaż materiały do nauki' : 'Ukryj materiały do nauki';
    if (!prep.hidden) jumpTo(byId('prep-title'));
  });
  const retake = byId('exam-retake');
  const recheck = byId('exam-recheck');
  const retryPanel = byId('exam-retry-panel');
  let nextAttempt = 0;
  let code = '';
  let answers = {};
  let editorId = null;
  let revision = 0;
  let savedRevision = 0;
  let clock = null;
  let expiresAt = 0;
  let ending = false;
  let saving = false;
  let saveTimer = null;

  function showMessage(message) {
    const notice = byId('exam-message');
    notice.textContent = message;
    notice.hidden = !message;
  }

  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(invitation)) {
    showMessage('Otwórz indywidualny link z zaproszenia do egzaminu.');
    return;
  }
  if (!config?.supabaseUrl) {
    showMessage('Test jest chwilowo niedostępny. Skontaktuj się z organizatorem.');
    return;
  }

  const endpoint = new URL('/functions/v1/sks-autoryzacja/test', config.supabaseUrl);

  async function request(action, draft = {}, version = 0, editor = null, keepalive = false, candidate = undefined) {
    const sentAt = performance.now();
    if (pilot) {
      if (pilotAccessLost) throw new Error('Zaloguj się ponownie.');
      const state = await window.SKAuth.pilotAttempt(invitation, action, draft, version, editor);
      return { state, observedAt: (sentAt + performance.now()) / 2 };
    }
    const response = await fetch(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: invitation, code, action, answers: draft, revision: version, editorId: editor, candidate }),
      signal: AbortSignal.timeout(12000), keepalive
    });
    if (!response.ok) throw new Error('test_request_failed');
    const state = await response.json();
    return { state, observedAt: (sentAt + performance.now()) / 2 };
  }

  // Keep the candidate's clock and automatic saving running during review.
  const review = document.createElement('dialog');
  review.id = 'exam-review';
  review.setAttribute('aria-labelledby', 'review-title');
  review.setAttribute('aria-describedby', 'review-summary review-info');
  const reviewTitle = block('h2', 'Zakończyć podejście?');
  reviewTitle.id = 'review-title';
  const reviewSummary = block('p', '');
  reviewSummary.id = 'review-summary';
  const reviewInfo = block('p', '');
  reviewInfo.id = 'review-info';
  const reviewTime = block('strong', '');
  const reviewActions = block('div', '', 'review-actions');
  const goBack = block('button', 'Wróć do pytań', 'button review-back');
  goBack.type = 'button';
  goBack.autofocus = true;
  const send = block('button', 'Wyślij test', 'button');
  send.type = 'button';
  reviewActions.append(goBack, send);
  review.append(reviewTitle, reviewSummary, reviewInfo, reviewTime, reviewActions);
  exam.after(review);
  const closeReview = () => { if (review.open) review.close(); };
  function reviewAnswers() {
    if (!editorId || ending || review.open) return;
    if (performance.now() >= expiresAt) { finishExam('status'); return; }
    const total = questions.querySelectorAll('fieldset').length;
    const count = Object.keys(answers).length;
    if (!total) return;
    reviewTitle.textContent = count ? 'Zakończyć podejście?' : 'Nie zaznaczono żadnej odpowiedzi';
    reviewSummary.textContent = 'Odpowiedzi ' + count + '/' + total + '. ' +
      (total === count ? 'Test jest kompletny.' : 'Pytania bez odpowiedzi — ' + (total - count) + '.');
    reviewInfo.textContent = count ? 'Po wysłaniu tego podejścia nie można już zmienić odpowiedzi.' :
      'Wróć do testu i zaznacz odpowiedź. Po upływie czasu podejście zakończy się automatycznie.';
    reviewTime.textContent = 'Pozostały czas ' + byId('exam-clock').textContent;
    goBack.textContent = count === total ? 'Wróć do pytań' : 'Wróć do pominiętych pytań';
    send.hidden = !count;
    if (typeof review.showModal === 'function') {
      review.showModal();
      goBack.focus();
    } else if (count && window.confirm(reviewSummary.textContent + ' ' + reviewInfo.textContent + ' Wysłać test?')) {
      finishExam(performance.now() >= expiresAt ? 'status' : 'submit');
    } else {
      goBack.click();
    }
  }
  goBack.addEventListener('click', () => {
    closeReview();
    const fields = [...questions.querySelectorAll('fieldset')];
    const field = fields.find(f => !f.querySelector('input:checked')) || fields[0];
    if (!field) return;
    field.scrollIntoView({ block: 'center' });
    (field.querySelector('input:checked') || field.querySelector('input'))?.focus({ preventScroll: true });
  });
  send.addEventListener('click', () => {
    if (!review.open || !editorId || ending || !Object.keys(answers).length) return;
    closeReview();
    finishExam(performance.now() >= expiresAt ? 'status' : 'submit');
  });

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
          revision += 1;
          updateProgress();
          saveStatus.textContent = 'Zapisuję odpowiedzi…';
          scheduleSave();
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
    if (review.open) reviewTime.textContent = 'Pozostały czas ' + byId('exam-clock').textContent;
    if (!seconds) closeReview();
    if (seconds === 0 && !ending && retryResult.hidden) finishExam('status');
  }

  function block(tag, text, cls) {
    const node = document.createElement(tag);
    node.textContent = text;
    if (cls) node.className = cls;
    return node;
  }
  function jumpTo(node) {
    node.focus({ preventScroll: true });
    node.scrollIntoView({ block: 'start' });
  }

  function studyButton(label, action) {
    const button = block('button', label, 'study-nav');
    button.type = 'button';
    button.addEventListener('click', action);
    return button;
  }

  function studyRow(label, kind, number = '') {
    const row = block('details', '', 'prep-lesson ' + kind);
    const heading = document.createElement('summary');
    heading.append(block('span', number, 'lesson-number'), block('span', label));
    row.append(heading);
    return row;
  }

  function showStudy(guide) {
    restoreAfterPrint();
    if (passedStudy) passedStudy.hidden = true;
    content.replaceChildren();
    byId('prep-tip').textContent = '';
    const available = !!guide && Array.isArray(guide.sections) && guide.sections.length > 0;
    prep.hidden = !available;
    byId('prep-link').hidden = !available;
    byId('goto-rules').hidden = !available || !result.hidden;
    if (!available) return;

    const count = guide.sections.reduce((total, item) => total + item.cases.length, 0);
    byId('prep-count').textContent = guide.sections.length + ' lekcji';
    byId('case-count').textContent = count + ' zadań';
    byId('prep-tip').textContent = guide.intro;

    const lessons = guide.sections.map((chapter, i) =>
      studyRow(chapter.title, 'chapter', String(i + 1).padStart(2, '0')));
    const closeLesson = lesson => {
      lesson.open = false;
      jumpTo(content.querySelector('summary'));
    };
    for (const [index, chapter] of guide.sections.entries()) {
      const lesson = lessons[index];
      const body = block('div', '', 'lesson-body');
      body.append(block('p', chapter.lead, 'prep-lead'));
      const steps = document.createElement('ol');
      for (const [label, text] of chapter.steps) {
        const item = document.createElement('li');
        item.append(block('h3', label), block('p', text));
        steps.append(item);
      }
      const focus = document.createElement('aside');
      focus.append(block('strong', chapter.focus[0]), block('p', chapter.focus[1]));
      body.append(steps, focus, block('h3', 'Sprawdź się', 'case-title'));
      for (const [prompt, reason] of chapter.cases) {
        const exercise = block('details', '', 'prep-case');
        const answer = block('div', '', 'case-answer');
        answer.append(block('strong', 'Omówienie'), block('p', reason));
        exercise.append(block('summary', prompt), answer);
        body.append(exercise);
      }
      const nav = block('div', '', 'lesson-nav');
      nav.append(studyButton('Do listy lekcji', () => closeLesson(lesson)));
      const next = lessons[index + 1];
      if (next) nav.append(studyButton('Następna lekcja', () => {
        lesson.open = false;
        next.open = true;
        jumpTo(next.querySelector('summary'));
      }));
      body.append(nav);
      lesson.append(body);
      content.append(lesson);
    }

    if (guide.plan?.length === 7) {
      const plan = studyRow('Plan powtórki na 7 dni', 'study-plan');
      const list = block('ol', '', 'plan-days');
      for (const [day, task] of guide.plan.entries()) {
        const entry = document.createElement('li');
        entry.append(block('strong', 'Dzień ' + (day + 1)), block('p', task));
        list.append(entry);
      }
      plan.append(list);
      content.append(plan);
    }
    const refs = studyRow('Źródła i dalsza lektura', 'study-refs');
    for (const [label, address] of guide.sources || []) {
      if (!address.startsWith('https://')) continue;
      const link = block('a', label);
      link.href = address;
      link.rel = 'noopener noreferrer';
      link.target = '_blank';
      refs.append(link);
    }
    content.append(refs);
  }

  function showRetry(state) {
    const n = Number(state.attempt_no || 1);
    const history = (state.past_results || []).map(r => 'Podejście '+r.attempt_no+' • '+r.score+'/30');
    byId('exam-result-history').textContent = history.join('   /   ');
    nextAttempt = 0;
    retake.hidden = recheck.hidden = true;
    retryPanel.hidden = state.passed || !state.attempt_no;
    if (retryPanel.hidden) return;
    const note = byId('exam-retry-note');
    if (n >= 3 || !state.retry_at) {
      note.textContent = pilot ? 'Koniec pilotażu. Wyniki trzech podejść znajdziesz w Centrali SKS.' :
        'Wykorzystano trzy podejścia. Nie płać ponownie. Jeśli przy zakupie obowiązywał podział ceny z opłatą 100 zł za przygotowanie i egzamin, Centrala zwróci 150 zł z wpłaty 250 zł lub 400 zł z wpłaty 500 zł. W razie pytań o wynik lub rozliczenie napisz na stop@h-core.edu.pl z adresu zgłoszenia. Nie podawaj kodu ani danych karty.';
    } else if (state.can_retry) {
      nextAttempt = n + 1;
      const title = n === 1 ? 'Pierwsza poprawka' : 'Druga i ostatnia poprawka';
      note.textContent = title + ' jest dostępna. Na rozwiązanie testu masz 45 minut od kliknięcia przycisku. Przed rozpoczęciem możesz wrócić do materiałów.';
      retake.textContent = n === 1 ? 'Rozpocznij pierwszą poprawkę' : 'Rozpocznij drugą poprawkę';
      retake.hidden = false;
    } else {
      const when = new Date(Math.ceil(Date.parse(state.retry_at)/1000)*1000).toLocaleString('pl-PL',{timeZone:'Europe/Warsaw'});
      note.textContent = 'Druga i ostatnia poprawka będzie dostępna od ' + when +
        ' (czas polski), 7 dni po pierwszej poprawce. ' + (pilot ? 'Wróć tu przez Centralę.' : 'Użyj tego samego linku i kodu z zaproszenia.');
      recheck.hidden = false;
    }
  }

  function stopEditing(keepCode = false) {
    closeReview();
    editorId = null;
    clearTimeout(saveTimer);
    saveTimer = null;
    clearInterval(clock);
    if (!keepCode) code = '';
    exam.hidden = true;
    questions.replaceChildren();
    answers = {};
    showStudy(null);
  }

  function showState({ state, observedAt }) {
    if (pilotAccessLost) return;
    if (state.status === 'name_required') {
      nameError('Sprawdź imię i nazwisko przed rozpoczęciem testu.', firstName);
      return;
    }
    if (state.status !== 'ready' && state.status !== 'unavailable') resetCandidate();
    if (['invalid', 'locked', 'reopened'].includes(state.status)) {
      stopEditing();
      result.hidden = true;
      codeForm.hidden = pilot;
      intro.hidden = true;
      const notice = {
        invalid: 'Sprawdź indywidualny link i kod w wiadomości e-mail.',
        locked: 'Zbyt wiele prób wpisania kodu. Spróbuj ponownie za 15 minut.',
        reopened: 'Test otwarto w innym oknie. Wpisz kod, aby kontynuować tutaj.'
      };
      showMessage(pilot ? 'Otwórz próbę ponownie z Centrali SKS.' : notice[state.status]);
      return;
    }
    if (state.status === 'unavailable') {
      showMessage('Test jest chwilowo niedostępny. Skontaktuj się z organizatorem.');
      return;
    }
    codeForm.hidden = true;

    if (state.status === 'ready') {
      showMessage('');
      result.hidden = true;
      showStudy(state.study);
      candidateBox.hidden = pilot;
      intro.hidden = false;
      (prep.hidden ? byId('rule-title') : byId('prep-title')).focus({ preventScroll: true });
    } else if (state.status === 'active') {
      if (state.editor_id) {
        closeReview();
        showStudy(null);
        result.hidden = true;
        retryPanel.hidden = true;
        byId('exam-attempt').textContent = 'Podejście ' + (state.attempt_no || 1) + '/3';
        editorId = state.editor_id;
        answers = state.answers;
        revision = state.revision;
        savedRevision = state.revision;
        renderQuestions(state.questions);
        updateProgress();
        showMessage('');
        intro.hidden = true;
        exam.hidden = false;
        byId('exam-attempt').focus({ preventScroll: true });
        exam.scrollIntoView?.({ block: 'start' });
        retryResult.hidden = true;
        setExamDisabled(false);
        saveStatus.textContent = Object.keys(answers).length ? 'Wczytano zapisane odpowiedzi.' : '';
      }
      savedRevision = Math.max(savedRevision, state.revision);
      expiresAt = observedAt + Date.parse(state.deadline) - Date.parse(state.server_time);
      clearInterval(clock);
      clock = setInterval(tick, 250);
      tick();
    } else if (state.status === 'finished') {
      const proofCode = !pilot && state.passed ? code : '';
      stopEditing(!!state.can_retry);
      codeInput.value = '';
      showMessage('');
      intro.hidden = true;
      result.hidden = false;
      const title = byId('exam-result-title');
      title.textContent = state.passed ? 'Test zaliczony' : 'Test niezaliczony';
      const score = 'Wynik ' + state.score + '/' + state.total;
      byId('exam-result-score').textContent = proofCode ? score : score + ' (próg 21/30).';
      byId('exam-result-note').textContent = proofCode
        ? 'Centrala SKS widzi Twój wynik. Nie musisz go wysyłać.'
        : 'Podejście ' + (state.attempt_no || 1) + ' z 3. ' + (pilot
          ? 'Wynik próby jest już dostępny w Centrali SKS.'
          : 'Wynik zapisaliśmy przy Twoim zgłoszeniu.');
      if (proofCode) {
        const panel = byId('sk-proof');
        result.parentElement.classList.add('proof-mode');
        try { window.SKProof.mount(panel,invitation,proofCode,config.supabaseUrl); }
        catch {
          panel.hidden=false;
          panel.textContent='Nie udało się otworzyć zgłoszenia. Wróć przez ten sam link i wpisz 8-cyfrowy kod z zaproszenia. W razie problemu napisz na stop@h-core.edu.pl bez załączników i kodu.';
        }
      }
      showRetry(state);
      showStudy(state.study);
      if (proofCode && passedStudy && !prep.hidden) {
        passedStudy.hidden = false;
        prep.hidden = true;
        passedStudy.setAttribute('aria-expanded', 'false');
        passedStudy.textContent = 'Pokaż materiały do nauki';
      }
      if (proofCode) {
        title.focus({ preventScroll: true });
        result.scrollIntoView({ block: 'start' });
      } else title.focus();
    }
  }

  async function enter(action, button, attempt = 0, candidate = undefined) {
    if (button.disabled) return;
    button.disabled = true;
    if (candidate) candidateBox.disabled = true;
    showMessage('');
    try {
      const response = await request(action, {}, attempt, null, false, candidate);
      if (candidate) candidateBox.disabled = false;
      showState(response);
    } catch {
      if (candidate) {
        candidateError.textContent = 'Nie potwierdzono rozpoczęcia. Otwórz ponownie link i wpisz kod, aby sprawdzić, czy test już trwa.';
        candidateError.hidden = false;
      } else showMessage('Nie udało się połączyć. Spróbuj ponownie.');
    } finally { button.disabled = false; candidateBox.disabled = false; }
  }

  function scheduleSave(delay = 250) {
    if (saveTimer !== null || saving || ending || !editorId || revision <= savedRevision || performance.now() >= expiresAt) return;
    saveTimer = setTimeout(saveAnswers, delay);
  }

  async function saveAnswers() {
    saveTimer = null;
    if (!editorId || ending || performance.now() >= expiresAt) return;
    const editor = editorId;
    saving = true;
    let delay = 250;
    try {
      const response = await request('save', { ...answers }, revision, editor);
      if (editor === editorId && !ending) {
        showState(response);
        if (editorId && savedRevision >= revision) saveStatus.textContent = 'Odpowiedzi zapisane.';
      }
    } catch {
      delay = 2000;
      if (editor === editorId && !ending) saveStatus.textContent = 'Zapis się nie udał. Ponawiam połączenie…';
    } finally {
      saving = false;
      scheduleSave(delay);
    }
  }

  async function finishExam(action) {
    if (ending || !editorId) return;
    ending = true;
    clearTimeout(saveTimer);
    saveTimer = null;
    retryResult.hidden = true;
    setExamDisabled(true);
    const submitAnswers = action === 'submit';
    const version = submitAnswers ? ++revision : revision;
    saveStatus.textContent = submitAnswers ? 'Wysyłam test…' : 'Sprawdzam stan testu…';
    try {
      // The final snapshot goes straight to the server while earlier saves may still be in flight.
      showState(await request(action, submitAnswers ? { ...answers } : {}, version, editorId));
      saveStatus.textContent = '';
    } catch {
      saveStatus.textContent = 'Nie udało się połączyć. Spróbuj ponownie.';
      retryResult.hidden = performance.now() < expiresAt;
    } finally {
      ending = false;
      if (editorId) {
        setExamDisabled(performance.now() >= expiresAt);
        scheduleSave();
      }
    }
  }

  codeForm.addEventListener('submit', event => {
    event.preventDefault();
    code = codeInput.value.trim();
    enter('open', codeForm.querySelector('button'));
  });
  retake.addEventListener('click', () => {
    if (nextAttempt && !retake.disabled && !pilotAccessLost) enter('start', retake, nextAttempt);
  });
  recheck.addEventListener('click', () => window.location.reload());
  byId('prep-link').addEventListener('click', () => jumpTo(byId('prep-title')));
  byId('goto-rules').addEventListener('click', () => jumpTo(byId('rule-title')));

  // Expand the teaching material for printing, then restore the reader's place.
  let printState = null;
  function expandForPrint() {
    if (prep.hidden || pilotAccessLost || printState) return;
    printState = [...content.querySelectorAll('details:not([open])')];
    for (const item of printState) item.open = true;
    document.body.classList.add('prep-print');
  }
  function restoreAfterPrint() {
    if (!printState) return;
    for (const item of printState) item.open = false;
    printState = null;
    document.body.classList.remove('prep-print');
  }
  window.addEventListener('beforeprint', expandForPrint);
  window.addEventListener('afterprint', restoreAfterPrint);
  byId('prep-print').addEventListener('click', () => {
    if (prep.hidden || pilotAccessLost) return;
    expandForPrint();
    try { window.print(); } catch { restoreAfterPrint(); }
  });
  start.addEventListener('click', () => {
    if (start.disabled || intro.hidden || pilotAccessLost) return;
    if (pilot) return enter('start', start);
    clearCandidateError();
    const candidate = readCandidate();
    if (candidate) enter('start', start, 0, candidate);
  });
  exam.addEventListener('submit', event => {
    event.preventDefault();
    reviewAnswers();
  });
  retryResult.addEventListener('click', () => finishExam('status'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !editorId || ending) return;
    const editor = editorId;
    request('status', {}, revision, editor).then(response => {
      if (editorId === editor && !ending) showState(response);
    }).catch(() => {});
  });
  window.addEventListener('pagehide', () => {
    if (editorId && !ending && revision > savedRevision && performance.now() < expiresAt) {
      request('save', { ...answers }, revision, editorId, true).catch(() => {});
    }
  });
  if (pilot) {
    byId('pilot-notice').hidden = false;
    byId('pilot-detail').hidden = false;
    window.addEventListener('sk:access', event => {
      if (event.detail?.isAdmin || event.detail?.mode === 'unavailable') return;
      pilotAccessLost = true;
      stopEditing();
      answers = {};
      questions.replaceChildren();
      intro.hidden = true;
      result.hidden = true;
      byId('exam-result-history').textContent = '';
      byId('exam-result-score').textContent = '';
      byId('exam-result-title').textContent = '';
      showMessage('Zaloguj się do Centrali SKS i otwórz swoją próbę ponownie.');
    });
    showMessage('Sprawdzam dostęp do próby…');
    request('open').then(showState).catch(() => {
      showMessage('Otwórz próbę po zalogowaniu do Centrali SKS w tej samej przeglądarce.');
    });
  } else codeForm.hidden = false;
})();
