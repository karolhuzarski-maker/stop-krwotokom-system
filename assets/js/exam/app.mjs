import { QUESTION_BANK } from './questions.mjs';
import {
  EXAM_CONFIG, createSession, restoreSession, remainingMs, scoreExam,
  completeSession, validateQuestions
} from './engine.mjs';

const STORAGE_KEY = 'sk-instructor-exam-prototype-v1';
const $ = id => document.getElementById(id);
const screens = ['start-screen', 'exam-screen', 'review-screen', 'result-screen'];
let session = null;
let timerHandle = null;
let warnedFiveMinutes = false;

function showScreen(id) {
  for (const screen of screens) $(screen).hidden = screen !== id;
}

function focusHeading(id) {
  requestAnimationFrame(() => $(id).focus({ preventScroll: true }));
}

function announce(message) {
  $('exam-announcement').textContent = message;
}

function storageWarning() {
  $('storage-warning').hidden = false;
}

function saveSession() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    storageWarning();
  }
}

function loadSession() {
  let saved;
  try {
    saved = localStorage.getItem(STORAGE_KEY);
  } catch {
    storageWarning();
    return null;
  }
  if (!saved) return null;
  let restored = null;
  try { restored = restoreSession(JSON.parse(saved), QUESTION_BANK); } catch { /* Uszkodzony zapis lokalny. */ }
  if (!restored) {
    try { localStorage.removeItem(STORAGE_KEY); } catch { storageWarning(); }
  }
  return restored;
}

function stopTimer() {
  if (timerHandle !== null) clearInterval(timerHandle);
  timerHandle = null;
}

function expireIfNeeded() {
  if (!session || session.status !== 'active' || remainingMs(session) > 0) return false;
  finish('time');
  return true;
}

function formatTime(ms) {
  const seconds = Math.ceil(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function updateTimer() {
  if (!session || session.status !== 'active') return;
  if (expireIfNeeded()) return;
  const left = remainingMs(session);
  $('timer').textContent = formatTime(left);
  $('review-timer').textContent = formatTime(left);
  $('timer').parentElement.classList.toggle('urgent', left <= 5 * 60 * 1000);
  $('review-timer').parentElement.classList.toggle('urgent', left <= 5 * 60 * 1000);
  if (left <= 5 * 60 * 1000 && !warnedFiveMinutes) {
    warnedFiveMinutes = true;
    announce('Do końca testu pozostało pięć minut.');
  }
}

function startTimer() {
  stopTimer();
  updateTimer();
  if (session?.status === 'active') timerHandle = setInterval(updateTimer, 1000);
}

function answeredCount() {
  return Object.keys(session.answers).length;
}

function makeMap(container, review = false) {
  container.replaceChildren();
  for (const [index, question] of QUESTION_BANK.entries()) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = String(index + 1);
    button.classList.toggle('is-answered', Object.hasOwn(session.answers, question.id));
    if (!review) {
      button.classList.toggle('is-current', index === session.currentIndex);
      if (index === session.currentIndex) button.setAttribute('aria-current', 'step');
    }
    button.setAttribute('aria-label', `Pytanie ${index + 1}, ${Object.hasOwn(session.answers, question.id) ? 'odpowiedziane' : 'bez odpowiedzi'}`);
    button.addEventListener('click', () => goToQuestion(index));
    container.append(button);
  }
}

function updateProgress() {
  const answered = answeredCount();
  $('answered-count').textContent = `${answered} / ${QUESTION_BANK.length}`;
  $('progress-track').setAttribute('aria-valuenow', String(answered));
  $('progress-fill').style.width = `${100 * answered / QUESTION_BANK.length}%`;
  makeMap($('question-map'));
}

function renderQuestion() {
  if (expireIfNeeded()) return;
  session.screen = 'question';
  saveSession();
  showScreen('exam-screen');
  const question = QUESTION_BANK[session.currentIndex];
  $('question-category').textContent = question.category;
  $('question-count').textContent = `PYTANIE ${session.currentIndex + 1} / ${QUESTION_BANK.length}`;
  $('question-title').textContent = question.prompt;
  $('question-image').hidden = !question.image;
  if (question.image) {
    $('question-photo').src = question.image.src;
    $('question-photo').alt = question.image.alt;
  } else {
    $('question-photo').removeAttribute('src');
    $('question-photo').alt = '';
  }
  const options = $('options');
  options.replaceChildren();

  for (const originalIndex of session.optionOrder[question.id]) {
    const label = document.createElement('label');
    label.className = 'answer-option';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'exam-answer';
    radio.value = String(originalIndex);
    radio.checked = session.answers[question.id] === originalIndex;
    radio.addEventListener('change', () => {
      if (expireIfNeeded()) return;
      session.answers[question.id] = originalIndex;
      saveSession();
      updateProgress();
    });
    const content = document.createElement('span');
    content.textContent = question.options[originalIndex];
    label.append(radio, content);
    options.append(label);
  }

  $('previous-button').disabled = session.currentIndex === 0;
  $('next-button').textContent = session.currentIndex === QUESTION_BANK.length - 1 ? 'Przejdź do podsumowania' : 'Następne pytanie';
  updateProgress();
  updateTimer();
  focusHeading('question-title');
}

function goToQuestion(index) {
  if (!session || session.status !== 'active' || expireIfNeeded()) return;
  session.currentIndex = index;
  renderQuestion();
}

function renderReview() {
  if (expireIfNeeded()) return;
  session.screen = 'review';
  saveSession();
  showScreen('review-screen');
  const unanswered = QUESTION_BANK.length - answeredCount();
  $('review-message').textContent = unanswered === 0
    ? 'Odpowiedziałeś na wszystkie 30 pytań. Możesz jeszcze zmienić odpowiedzi przed zakończeniem.'
    : `Bez odpowiedzi: ${unanswered}. Puste odpowiedzi dają 0 punktów. Możesz wrócić do pytań lub zakończyć test teraz.`;
  makeMap($('review-map'), true);
  focusHeading('review-title');
}

function renderResult() {
  stopTimer();
  showScreen('result-screen');
  const score = scoreExam(QUESTION_BANK, session.answers);
  $('result-panel').classList.toggle('is-passed', score.passed);
  $('result-status').textContent = score.passed ? 'PRÓG OSIĄGNIĘTY' : 'PRÓG NIEOSIĄGNIĘTY';
  $('result-title').textContent = score.passed ? 'Test zaliczony w podglądzie.' : 'Test niezaliczony w podglądzie.';
  $('result-number').textContent = `${score.correct} / ${score.total}`;
  $('result-percent').textContent = `${score.percent}% poprawnych odpowiedzi`;
  $('result-detail').textContent = `Próg: ${score.threshold} poprawnych odpowiedzi z ${score.total}. ` +
    (session.completionReason === 'time' ? 'Czas upłynął; test został zakończony automatycznie.' :
      `Udzielono odpowiedzi na ${score.answered} z ${score.total} pytań.`);
  focusHeading('result-title');
}

function finish(reason) {
  if (!session || session.status !== 'active') return;
  session = completeSession(session, QUESTION_BANK, Date.now(), reason);
  saveSession();
  if ($('submit-dialog').open) $('submit-dialog').close();
  renderResult();
  if (session.completionReason === 'time') announce('Czas upłynął. Test został zakończony.');
}

function renderStart() {
  showScreen('start-screen');
  const active = session?.status === 'active';
  $('start-button').textContent = active ? 'Wznów test' : 'Rozpocznij test';
  $('resume-note').hidden = !active;
}

function wireEvents() {
  $('start-button').addEventListener('click', () => {
    if (session?.status === 'active') {
      if (expireIfNeeded()) return;
    } else {
      session = createSession(QUESTION_BANK);
      saveSession();
    }
    warnedFiveMinutes = false;
    if (session.screen === 'review') renderReview();
    else renderQuestion();
    startTimer();
  });
  $('previous-button').addEventListener('click', () => goToQuestion(session.currentIndex - 1));
  $('next-button').addEventListener('click', () => {
    if (session.currentIndex === QUESTION_BANK.length - 1) renderReview();
    else goToQuestion(session.currentIndex + 1);
  });
  $('review-button').addEventListener('click', renderReview);
  $('back-button').addEventListener('click', () => goToQuestion(session.currentIndex));
  $('submit-button').addEventListener('click', () => {
    if (expireIfNeeded()) return;
    const unanswered = QUESTION_BANK.length - answeredCount();
    $('submit-dialog-description').textContent = unanswered
      ? `Pozostało ${unanswered} pytań bez odpowiedzi. Za każde z nich otrzymasz 0 punktów. Zakończenie jest ostateczne w tej próbie.`
      : 'Odpowiedziałeś na wszystkie pytania. Zakończenie jest ostateczne w tej próbie.';
    $('submit-dialog').showModal();
  });
  $('cancel-submit').addEventListener('click', () => $('submit-dialog').close());
  $('confirm-submit').addEventListener('click', () => finish('manual'));
  $('retry-button').addEventListener('click', () => {
    session = createSession(QUESTION_BANK);
    warnedFiveMinutes = false;
    saveSession();
    renderQuestion();
    startTimer();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && session?.status === 'active') updateTimer();
  });
  window.addEventListener('pageshow', () => {
    if (session?.status === 'active') updateTimer();
  });
}

validateQuestions(QUESTION_BANK);
session = loadSession();
if (session?.status === 'active' && remainingMs(session) === 0) finish('time');
else if (session?.status === 'completed') renderResult();
else renderStart();
wireEvents();
$('start-button').disabled = false;
