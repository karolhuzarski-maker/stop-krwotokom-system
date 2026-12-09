export const EXAM_CONFIG = Object.freeze({
  version: 2,
  durationMs: 45 * 60 * 1000,
  passPercent: 70
});

export function requiredCorrect(total, passPercent = EXAM_CONFIG.passPercent) {
  if (!Number.isInteger(total) || total < 1) throw new RangeError('Nieprawidłowa liczba pytań.');
  return Math.ceil(total * passPercent / 100);
}

export function validateQuestions(questions) {
  if (!Array.isArray(questions) || questions.length !== 30) {
    throw new Error('Wersja robocza egzaminu wymaga dokładnie 30 pytań.');
  }
  const ids = new Set();
  const prompts = new Set();
  for (const question of questions) {
    const normalizedPrompt = typeof question?.prompt === 'string' ? question.prompt.trim().toLocaleLowerCase('pl') : '';
    if (!question || typeof question.id !== 'string' || ids.has(question.id) ||
        typeof question.category !== 'string' || typeof question.source !== 'string' ||
        !normalizedPrompt || prompts.has(normalizedPrompt) ||
        typeof question.rationale !== 'string' || !question.rationale.trim() ||
        !Array.isArray(question.options) ||
        question.options.length !== 4 || question.options.some(option => typeof option !== 'string' || !option.trim()) ||
        new Set(question.options.map(option => option.trim().toLocaleLowerCase('pl'))).size !== 4 ||
        (question.image !== undefined && (!question.image ||
          !/^\.\.\/assets\/images\/[a-z0-9.-]+\.(?:webp|png|jpg)$/.test(question.image.src) ||
          typeof question.image.alt !== 'string' || !question.image.alt.trim())) ||
        !Number.isInteger(question.correctIndex) || question.correctIndex < 0 || question.correctIndex > 3) {
      throw new Error('Nieprawidłowe pytanie lub powtórzony identyfikator: ' + (question?.id ?? '?'));
    }
    ids.add(question.id);
    prompts.add(normalizedPrompt);
  }
}

function shuffledIndices(size, random) {
  const indices = Array.from({ length: size }, (_, index) => index);
  for (let i = size - 1; i > 0; i--) {
    const value = random();
    if (!Number.isFinite(value) || value < 0 || value >= 1) throw new RangeError('Nieprawidłowy generator losowy.');
    const j = Math.floor(value * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  return indices;
}

export function createSession(questions, now = Date.now(), random = Math.random) {
  validateQuestions(questions);
  if (!Number.isFinite(now) || now < 0) throw new RangeError('Nieprawidłowy czas rozpoczęcia.');
  return {
    version: EXAM_CONFIG.version,
    startedAt: now,
    deadlineAt: now + EXAM_CONFIG.durationMs,
    currentIndex: 0,
    screen: 'question',
    status: 'active',
    completedAt: null,
    completionReason: null,
    answers: {},
    optionOrder: Object.fromEntries(questions.map(q => [q.id, shuffledIndices(q.options.length, random)]))
  };
}

export function restoreSession(value, questions) {
  validateQuestions(questions);
  if (!value || typeof value !== 'object' || value.version !== EXAM_CONFIG.version ||
      !Number.isSafeInteger(value.startedAt) || value.startedAt < 0 ||
      value.deadlineAt !== value.startedAt + EXAM_CONFIG.durationMs ||
      !Number.isInteger(value.currentIndex) || value.currentIndex < 0 || value.currentIndex >= questions.length ||
      !['question', 'review'].includes(value.screen) ||
      !['active', 'completed'].includes(value.status) ||
      !value.answers || typeof value.answers !== 'object' || Array.isArray(value.answers) ||
      !value.optionOrder || typeof value.optionOrder !== 'object' || Array.isArray(value.optionOrder)) return null;

  const known = new Map(questions.map(question => [question.id, question]));
  if (Object.keys(value.optionOrder).length !== questions.length ||
      Object.entries(value.optionOrder).some(([id, order]) => {
        const q = known.get(id);
        return !q || !Array.isArray(order) || order.length !== q.options.length ||
          [...order].sort().some((index, i) => index !== i);
      }) ||
      Object.entries(value.answers).some(([id, index]) => {
        const q = known.get(id);
        return !q || !Number.isInteger(index) || index < 0 || index >= q.options.length;
      })) return null;

  if (value.status === 'active' && (value.completedAt !== null || value.completionReason !== null)) return null;
  if (value.status === 'completed' &&
      (!Number.isSafeInteger(value.completedAt) || value.completedAt < value.startedAt ||
       !['manual', 'time'].includes(value.completionReason))) return null;

  return value;
}

export function remainingMs(session, now = Date.now()) {
  return session.status === 'completed' ? 0 : Math.max(0, session.deadlineAt - now);
}

export function scoreExam(questions, answers) {
  validateQuestions(questions);
  const correct = questions.reduce((count, question) => count + (answers[question.id] === question.correctIndex ? 1 : 0), 0);
  const answered = questions.reduce((count, question) => count + (Object.hasOwn(answers, question.id) ? 1 : 0), 0);
  const threshold = requiredCorrect(questions.length);
  return {
    correct,
    answered,
    total: questions.length,
    threshold,
    percent: Math.round(correct * 100 / questions.length),
    passed: correct >= threshold
  };
}

export function completeSession(session, questions, now = Date.now(), reason = 'manual') {
  if (session.status === 'completed') return session;
  if (!['manual', 'time'].includes(reason)) throw new Error('Nieprawidłowy powód zakończenia.');
  if (reason === 'manual' && remainingMs(session, now) === 0) reason = 'time';
  return {
    ...session,
    status: 'completed',
    completedAt: now,
    completionReason: reason,
    screen: 'review',
    // Wynik jest liczony ponownie z odpowiedzi przy każdym wyświetleniu.
    answers: { ...session.answers }
  };
}
