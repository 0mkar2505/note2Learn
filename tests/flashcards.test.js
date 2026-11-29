import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import * as cardModule from '../api/flashcards.js';
import {
  fillFlashcardPrint,
  studyPrintSource
} from '../frontend/js/shared/study-print.js';
import * as ui from '../frontend/js/shared/ui.js';

const tick = () => new Promise(resolve => setImmediate(resolve));
const stamp = value => ({ toMillis: () => value });
const subjects = [
  { id: 'web', subjectName: 'Web Technology' },
  { id: 'java', subjectName: 'Java' }
];

async function page(t, name, cards, query = '') {
  const dom = new JSDOM(
    await readFile(new URL(`../frontend/${name}.html`, import.meta.url), 'utf8'),
    { url: `http://localhost/${name}.html${query}` }
  );
  t.after(() => dom.window.close());
  const { window } = dom;
  const { document } = window;
  window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  window.confirm = () => true;
  const calls = [];
  let printed;
  const watchers = {};
  const flashcards = {
    async save(...args) {
      calls.push(['save', ...args]);
    },
    async remove(...args) {
      calls.push(['remove', ...args]);
    },
    async review(...args) {
      calls.push(['review', ...args]);
    }
  };
  const library = {
    watch(uid, collection, change) {
      watchers[collection] = change;
      queueMicrotask(() => change(collection === 'subjects' ? subjects : cards));
      return () => {};
    }
  };
  let leave;
  const privatePage = {
    openPrivatePage(ready, onLeave) {
      leave = onLeave;
      onLeave();
      ready({ uid: 'alice' });
    }
  };
  const dependencies = {
    '../../../api/flashcards.js': { ...cardModule, flashcards },
    '../../../api/library.js': { library },
    '../shared/private-page.js': privatePage,
    '../shared/study-print.js': {
      fillFlashcardPrint,
      printStudyPdf(button, message, fill) {
        printed = new window.DOMParser().parseFromString(studyPrintSource, 'text/html');
        fill(printed);
      }
    },
    '../shared/ui.js': ui
  };
  const context = vm.createContext({
    window,
    document,
    location: window.location,
    URLSearchParams,
    console
  });
  const module = new vm.SourceTextModule(
    await readFile(new URL(`../frontend/js/pages/${name}.js`, import.meta.url), 'utf8'),
    { context }
  );
  await module.link(specifier => {
    const values = dependencies[specifier];
    assert.ok(values, `Unexpected import: ${specifier}`);
    return new vm.SyntheticModule(
      Object.keys(values),
      function () {
        for (const [key, value] of Object.entries(values)) this.setExport(key, value);
      },
      { context }
    );
  });
  await module.evaluate();
  await tick();
  function input(selector, value) {
    const field = document.querySelector(selector);
    field.value = value;
    field.dispatchEvent(new window.Event('input', { bubbles: true }));
  }
  return {
    document,
    window,
    flashcards,
    calls,
    watchers,
    input,
    leave: () => leave(),
    printed: () => printed
  };
}

test('flashcard input is bounded and reviewed-card counts do not count repeated ratings twice', () => {
  assert.deepEqual(cardModule.flashcardInput(' Q ', ' A\nB ', 'web'), {
    question: 'Q',
    answer: 'A\nB',
    subjectId: 'web'
  });
  assert.throws(() => cardModule.flashcardInput(' ', 'A', 'web'));
  assert.throws(() => cardModule.flashcardInput('Q', ' ', 'web'));
  assert.throws(() => cardModule.flashcardInput('Q', 'A', ''));
  assert.throws(() => cardModule.flashcardInput('x'.repeat(2001), 'A', 'web'));
  assert.throws(() => cardModule.flashcardInput('Q', 'x'.repeat(10001), 'web'));
  const cards = [
    {
      question: 'HTML',
      answer: 'Markup',
      subjectId: 'web',
      revisionStatus: 'known',
      reviewCount: 9
    },
    {
      question: 'Threads',
      answer: 'Concurrency',
      subjectId: 'java',
      revisionStatus: 'new',
      reviewCount: 0
    }
  ];
  assert.equal(cardModule.revisionSummary(cards).reviewed, 1);
  assert.equal(cardModule.revisionSummary(cards).new, 1);
  assert.equal(cardModule.filterFlashcards(cards, 'MARKUP', 'web').length, 1);
  assert.equal(cardModule.filterFlashcards(cards, 'MARKUP', 'java').length, 0);
});

test('card management uses safe text and preserves input on a failed save', async t => {
  const app = await page(t, 'flashcards', [
    {
      id: 'one',
      subjectId: 'web',
      question: '<script>Unsafe()</script>',
      answer: '<img src=x onerror=Unsafe()>',
      revisionStatus: 'new',
      updatedAt: stamp(1)
    }
  ]);
  assert.equal(app.document.querySelector('#card-list script'), null);
  assert.equal(app.document.querySelector('#card-list img'), null);
  assert.match(app.document.querySelector('.card-answer p').textContent, /<img/);
  app.document.querySelector('#new-card').click();
  app.input('#card-question', 'What is HTML?');
  app.input('#card-answer', 'A markup language.');
  app.input('#card-editor-subject', 'web');
  app.flashcards.save = async () => {
    throw new Error('Unable to save right now.');
  };
  app.document
    .querySelector('#card-form')
    .dispatchEvent(new app.window.Event('submit', { cancelable: true }));
  await tick();
  assert.equal(app.document.querySelector('#card-editor').open, true);
  assert.equal(app.document.querySelector('#card-answer').value, 'A markup language.');
  assert.match(app.document.querySelector('#card-message').textContent, /Unable to save/);
  app.flashcards.save = async (...args) => {
    app.calls.push(['save', ...args]);
  };
  app.document
    .querySelector('#card-form')
    .dispatchEvent(new app.window.Event('submit', { cancelable: true }));
  await tick();
  assert.equal(app.calls[0][1], 'alice');
  assert.equal(app.calls[0][2].subjectId, 'web');
  assert.equal(app.document.querySelector('#card-editor').open, false);
});

test('card deletion waits for confirmation and checks the saved version', async t => {
  const app = await page(t, 'flashcards', [
    {
      id: 'one',
      subjectId: 'web',
      question: 'Question',
      answer: 'Answer',
      revisionStatus: 'known',
      updatedAt: stamp(12)
    }
  ]);
  app.document.querySelector('[aria-label="Delete Question"]').click();
  assert.equal(app.calls.length, 0);
  assert.equal(app.document.querySelector('#delete-dialog').open, true);
  app.document.querySelector('#confirm-delete').click();
  await tick();
  assert.deepEqual(app.calls[0], ['remove', 'alice', 'one', 12]);
});

test('revision requires answer reveal and advances only after a successful rating save', async t => {
  const initial = [
    {
      id: 'one',
      subjectId: 'web',
      question: 'Question one',
      answer: 'Answer one',
      revisionStatus: 'new',
      reviewCount: 0,
      createdAt: stamp(1)
    },
    {
      id: 'two',
      subjectId: 'web',
      question: 'Question two',
      answer: 'Answer two',
      revisionStatus: 'new',
      reviewCount: 0,
      createdAt: stamp(2)
    }
  ];
  const app = await page(t, 'revision', initial);
  const known = app.document.querySelector('[data-rating="known"]');
  assert.equal(known.disabled, true);
  assert.equal(app.document.querySelector('#revision-text').textContent, 'Question one');
  app.document.querySelector('#flip-card').click();
  assert.equal(app.document.querySelector('#revision-text').textContent, 'Answer one');
  assert.equal(known.disabled, false);
  app.flashcards.review = async () => {
    throw new Error('Try the save again.');
  };
  known.click();
  await tick();
  assert.equal(app.document.querySelector('#revision-text').textContent, 'Answer one');
  assert.equal(known.disabled, false);
  app.flashcards.review = async (...args) => {
    app.calls.push(['review', ...args]);
  };
  known.click();
  await tick();
  assert.deepEqual(app.calls[0], ['review', 'alice', 'one', 'known']);
  assert.equal(app.document.querySelector('#revision-text').textContent, 'Question two');
  assert.equal(known.disabled, true);
  app.watchers.flashcards([
    { ...initial[0], revisionStatus: 'known', reviewCount: 1 },
    initial[1]
  ]);
  assert.equal(
    app.document.querySelector('#progress-label').textContent,
    '1 of 2 cards reviewed'
  );
  app.document.querySelector('#previous-card').click();
  assert.equal(app.document.querySelector('#revision-text').textContent, 'Question one');
});

test('saved progress returns, switching subjects hides the answer, and leaving clears private text', async t => {
  const app = await page(t, 'revision', [
    {
      id: 'one',
      subjectId: 'web',
      question: 'Saved question',
      answer: 'Saved answer',
      revisionStatus: 'revise',
      reviewCount: 3,
      createdAt: stamp(1)
    }
  ]);
  assert.equal(app.document.querySelector('#revise-count').textContent, '1');
  assert.equal(
    app.document.querySelector('#progress-label').textContent,
    '1 of 1 cards reviewed'
  );
  app.document.querySelector('#flip-card').click();
  const filter = app.document.querySelector('#revision-subject');
  filter.value = 'java';
  filter.dispatchEvent(new app.window.Event('change'));
  assert.equal(app.document.querySelector('#revision-panel').hidden, true);
  assert.equal(app.document.querySelector('#revision-empty').hidden, false);
  filter.value = 'web';
  filter.dispatchEvent(new app.window.Event('change'));
  assert.equal(
    app.document.querySelector('#revision-text').textContent,
    'Saved question'
  );
  app.leave();
  assert.equal(app.document.querySelector('#revision-text').textContent, '');
  assert.equal(app.document.querySelector('#revision-statistics').hidden, true);
});

test('a recent-flashcard link selects that card after the initial authentication cleanup', async t => {
  const app = await page(
    t,
    'revision',
    [
      {
        id: 'one',
        subjectId: 'web',
        question: 'First question',
        answer: 'First answer',
        revisionStatus: 'new',
        reviewCount: 0,
        createdAt: stamp(1)
      },
      {
        id: 'two',
        subjectId: 'web',
        question: 'Selected question',
        answer: 'Selected answer',
        revisionStatus: 'new',
        reviewCount: 0,
        createdAt: stamp(2)
      }
    ],
    '?subject=web&card=two'
  );
  assert.equal(
    app.document.querySelector('#revision-text').textContent,
    'Selected question'
  );
  assert.equal(app.document.querySelector('#card-position').textContent, 'Card 2 of 2');
  assert.equal(app.document.querySelector('[data-rating="known"]').disabled, true);
});

test('individual flashcards export the question and answer beside Edit', async t => {
  const app = await page(t, 'flashcards', [
    {
      id: 'example',
      subjectId: 'web',
      question: 'What is a join?',
      answer: '<img src=x> joins tables'
    }
  ]);
  const print = app.document.querySelector('[aria-label="Save as PDF: What is a join?"]');
  assert.equal(print.previousElementSibling.textContent, 'Edit');
  print.click();
  const printable = app.printed();
  assert.equal(printable.title, 'Flashcard - What is a join?');
  assert.equal(printable.querySelector('header p').textContent, 'Web Technology');
  assert.deepEqual(
    [...printable.querySelectorAll('section p')].map(p => p.textContent),
    ['What is a join?', '<img src=x> joins tables']
  );
  assert.equal(printable.querySelector('img'), null);
});
