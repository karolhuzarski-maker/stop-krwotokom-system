const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const exam = import('../assets/js/exam/engine.mjs');
const bank = import('../assets/js/exam/questions.mjs');

test('bank has 30 distinct single-choice questions with source and editorial rationale', async () => {
  const { validateQuestions, requiredCorrect } = await exam;
  const { QUESTION_BANK } = await bank;
  assert.doesNotThrow(() => validateQuestions(QUESTION_BANK));
  assert.equal(QUESTION_BANK.length, 30);
  assert.equal(new Set(QUESTION_BANK.map(q => q.id)).size, 30);
  assert.ok(QUESTION_BANK.every(q => q.source.startsWith('SK-')));
  assert.ok(QUESTION_BANK.every(q => q.rationale.trim().length >= 20));
  assert.deepEqual(
    Object.fromEntries([...new Set(QUESTION_BANK.map(q => q.category))].map(category =>
      [category, QUESTION_BANK.filter(q => q.category === category).length])),
    {
      'Rozpoznanie i bezpieczeństwo': 4,
      'Ucisk i opatrunek': 5,
      'Pakowanie ran': 5,
      'Opaska uciskowa': 7,
      'Dobór techniki': 4,
      'Ponowna ocena': 2,
      'Prowadzenie ćwiczeń': 3
    }
  );
  for (const q of QUESTION_BANK.filter(q => q.image)) {
    assert.ok(fs.existsSync(path.resolve(__dirname, '../test-instruktora', q.image.src)), `Brak zdjęcia: ${q.image.src}`);
  }
  assert.equal(requiredCorrect(QUESTION_BANK.length), 21);
});

test('sessions from the old question set cannot be resumed or regraded', async () => {
  const { createSession, restoreSession } = await exam;
  const { QUESTION_BANK } = await bank;
  const old = createSession(QUESTION_BANK, Date.now());
  old.version = 1;
  assert.equal(restoreSession(old, QUESTION_BANK), null);
});

test('21 correct answers pass; 20 correct plus blanks or wrong answers fail', async () => {
  const { scoreExam } = await exam;
  const { QUESTION_BANK: questions } = await bank;
  const first21 = Object.fromEntries(questions.slice(0, 21).map(q => [q.id, q.correctIndex]));
  const passed = scoreExam(questions, first21);
  assert.deepEqual({ correct: passed.correct, answered: passed.answered, threshold: passed.threshold, passed: passed.passed },
    { correct: 21, answered: 21, threshold: 21, passed: true });
  const first20 = Object.fromEntries(questions.slice(0, 20).map(q => [q.id, q.correctIndex]));
  const failed = scoreExam(questions, first20);
  assert.equal(failed.passed, false);
  assert.equal(failed.correct, 20);
  assert.equal(failed.percent, 67);
  const allWrong = Object.fromEntries(questions.map(q => [q.id, (q.correctIndex + 1) % q.options.length]));
  assert.equal(scoreExam(questions, allWrong).correct, 0);
});

test('timer persists across reload and an expired manual finish becomes a time finish', async () => {
  const { EXAM_CONFIG, createSession, restoreSession, remainingMs, completeSession } = await exam;
  const { QUESTION_BANK: questions } = await bank;
  const start = 1_800_000_000_000;
  const session = createSession(questions, start, () => .5);
  const copy = restoreSession(JSON.parse(JSON.stringify(session)), questions);
  assert.ok(copy);
  assert.equal(remainingMs(copy, start), EXAM_CONFIG.durationMs);
  assert.equal(remainingMs(copy, start + EXAM_CONFIG.durationMs - 1), 1);
  assert.equal(remainingMs(copy, start + EXAM_CONFIG.durationMs), 0);
  const ended = completeSession(copy, questions, start + EXAM_CONFIG.durationMs + 1, 'manual');
  assert.equal(ended.completionReason, 'time');
  assert.equal(restoreSession(JSON.parse(JSON.stringify(ended)), questions)?.status, 'completed');
});

test('every attempt has valid answer ordering and malformed saved state is rejected', async () => {
  const { createSession, restoreSession } = await exam;
  const { QUESTION_BANK: questions } = await bank;
  const session = createSession(questions, Date.now(), () => .3);
  for (const q of questions) assert.deepEqual([...session.optionOrder[q.id]].sort(), [0, 1, 2, 3]);
  const tampered = JSON.parse(JSON.stringify(session));
  tampered.optionOrder[questions[0].id] = [0, 0, 1, 2];
  assert.equal(restoreSession(tampered, questions), null);
  const invalidAnswer = JSON.parse(JSON.stringify(session));
  invalidAnswer.answers[questions[0].id] = 4;
  assert.equal(restoreSession(invalidAnswer, questions), null);
  const invalidDeadline = JSON.parse(JSON.stringify(session));
  invalidDeadline.deadlineAt += 60_000;
  assert.equal(restoreSession(invalidDeadline, questions), null);
});
