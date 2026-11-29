import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import * as quizModel from '../api/quizzes.js';
import { pairIssue, readQuestionPairs } from '../api/question-pairs.js';
import * as ui from '../frontend/js/shared/ui.js';

test('the importer accepts numbered answers and alternate labels without splitting answer steps', () => {
  const separate = readQuestionPairs(
    'Question 1. [MCQ] What is HTML?\nA) Paint\nB) Markup\nQ2. HTML is markup.',
    '2. True\n1. B.'
  ).rows;
  assert.equal(separate[0].answer, 'B.');
  assert.equal(separate[1].kind, 'True/False');
  assert.equal(pairIssue(separate[0], new Set()), '');
  assert.equal(quizModel.quizQuestion(separate[0]).correct, 'B');
  const combined = readQuestionPairs(
    'Q1. First\nAns: Explanation\n1. Supporting step\nQ2. Second\nSolution: Example'
  ).rows;
  assert.equal(combined[0].answer, 'Explanation\n1. Supporting step');
  assert.equal(combined[1].answer, 'Example');
});

test('a scored quiz saves and retries the same attempt, and written practice reveals its answer', async (t) => {
  const html = await readFile(new URL('../frontend/quiz.html', import.meta.url), 'utf8');
  const script = await readFile(
    new URL('../frontend/js/pages/quiz.js', import.meta.url),
    'utf8'
  );
  const dom = new JSDOM(html, {
    url: 'https://note2learn.test/quiz.html?bank=sample',
    runScripts: 'outside-only'
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  const field = (id) => w.document.getElementById(id);
  const bank = { id: 'sample', title: 'HTML practice', subjectId: 'web' };
  const saved = [];
  let plan;
  let attempts;
  let leave;
  const tick = () => new Promise((resolve) => setImmediate(resolve));

  Object.assign(w, {
    ...quizModel,
    ...ui,
    openPrivatePage(ready, cleanup) {
      leave = cleanup;
      cleanup();
      ready({ uid: 'alice' });
    },
    billing: {
      watchSubscription(uid, change) {
        plan = change;
        change(null, true);
        return () => {};
      }
    },
    library: {
      watch(uid, collection, change) {
        if (collection === 'subjects') change([{ id: 'web', subjectName: 'Web' }]);
        if (collection === 'questionBanks') change([bank]);
        if (collection === 'quizAttempts') attempts = change;
        return () => {};
      }
    },
    questionBanks: {
      async read() {
        return [
          {
            number: '1',
            kind: 'MCQ',
            question: 'What is HTML?\nA. Markup\nB. Styling',
            answer: 'A'
          },
          {
            number: '2',
            kind: 'True/False',
            question: 'HTML is styling.',
            answer: 'False'
          },
          {
            number: '3',
            kind: 'Descriptive',
            question: 'Explain markup',
            answer: 'It adds structure.'
          }
        ];
      }
    },
    quizzes: {
      async save(uid, id, bank, score) {
        saved.push({ uid, id, bank, score });
        if (saved.length === 1) throw new Error('Network lost');
        attempts([{ id, bankTitle: bank.title, ...score }]);
      }
    }
  });
  w.eval(script.slice(script.indexOf('const field')));
  assert.equal(field('quiz-bank').value, 'sample');
  field('start-quiz').click();
  await tick();
  assert.equal(field('quiz-prompt').textContent, 'What is HTML?');
  const answer = (choice) => {
    w.document.querySelector('input[value="' + choice + '"]').checked = true;
    field('quiz-form').dispatchEvent(new w.Event('submit', { cancelable: true }));
  };
  answer('A');
  assert.match(field('quiz-feedback').textContent, /^Correct/);
  field('next-question').click();
  answer('true');
  assert.match(field('quiz-feedback').textContent, /^Incorrect/);
  field('next-question').click();
  await tick();
  assert.match(field('score-summary').textContent, /1\/2 correct \(50%\)/);
  assert.equal(field('retry-result').hidden, false);
  field('retry-result').click();
  await tick();
  assert.deepEqual(
    saved.map((row) => row.id),
    [saved[0].id, saved[0].id]
  );
  assert.match(field('quiz-history').textContent, /1\/2 \(50%\)/);
  field('another-quiz').click();
  field('quiz-mode').value = 'written';
  field('start-quiz').click();
  await tick();
  assert.equal(field('quiz-prompt').textContent, 'Explain markup');
  field('written-response').value = 'A learner response';
  field('quiz-form').dispatchEvent(new w.Event('submit', { cancelable: true }));
  assert.match(field('quiz-feedback').textContent, /It adds structure/);
  field('next-question').click();
  assert.match(field('score-summary').textContent, /Practiced 1/);
  assert.equal(saved.length, 2);
  plan(null, false);
  assert.equal(field('quiz-setup').hidden, true);
  assert.equal(field('score-summary').textContent, '');
  assert.match(field('quiz-history').textContent, /1\/2/);
  leave();
  assert.equal(field('quiz-history').textContent, '');
});
