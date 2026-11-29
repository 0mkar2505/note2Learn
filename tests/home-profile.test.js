import * as quizModel from '../api/quizzes.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import * as model from '../api/library-model.js';
import * as cardModel from '../api/flashcards.js';
import * as validation from '../frontend/js/shared/validation.js';
import * as ui from '../frontend/js/shared/ui.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));
const stamp = (value) => ({ toMillis: () => value, toDate: () => new Date(value) });

async function page(t, name, records = {}) {
  const dom = new JSDOM(
    await readFile(new URL(`../frontend/${name}.html`, import.meta.url), 'utf8'),
    { url: `http://localhost/${name}.html` }
  );
  t.after(() => dom.window.close());
  const watchers = {};
  const errors = {};
  const calls = [];
  let saved = { name: 'Lila Student', email: 'lila@example.test', updatedAt: stamp(Date.UTC(2026, 10, 15)) };
  const profile = {
    async ensureProfile() {
      return saved;
    },
    async loadProfile() {
      return saved;
    },
    async saveProfile(user, name) {
      calls.push([user.uid, name]);
      saved = { ...saved, name };
    }
  };
  const library = {
    watch(uid, collection, change, error) {
      watchers[collection] = change;
      errors[collection] = error;
      queueMicrotask(() => change(records[collection] || []));
      return () => {};
    }
  };
  let leave;
  const privatePage = {
    openPrivatePage(ready, onLeave) {
      leave = onLeave;
      onLeave();
      ready({
        uid: 'alice',
        displayName: 'Lila',
        email: 'lila@example.test',
        emailVerified: false,
        metadata: { creationTime: '2026-11-01T00:00:00Z' }
      });
    }
  };
  const dependencies = {
    '../../../api/library.js': { library },
    '../../../api/quizzes.js': quizModel,
    '../../../api/billing.js': {
      billing: {
        watchSubscription(uid, change) {
          queueMicrotask(() => change(null, records.pro === true));
          return () => {};
        }
      }
    },
    '../../../api/profile.js': {
      ...profile,
      saveProfile: (...args) => profile.saveProfile(...args)
    },
    '../../../api/library-model.js': model,
    '../../../api/flashcards.js': cardModel,
    '../shared/private-page.js': privatePage,
    '../shared/validation.js': validation,
    '../shared/ui.js': ui
  };
  const context = vm.createContext({
    window: dom.window,
    document: dom.window.document,
    Intl
  });
  const moduleName = name === 'workspace' ? 'workspace' : 'profile';
  const module = new vm.SourceTextModule(
    await readFile(
      new URL(`../frontend/js/pages/${moduleName}.js`, import.meta.url),
      'utf8'
    ),
    { context }
  );
  await module.link((specifier) => {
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
  return {
    document: dom.window.document,
    window: dom.window,
    watchers,
    errors,
    profile,
    calls,
    leave: () => leave()
  };
}

test('Home shows actual counts and newest four notes/cards with safe deep links', async (t) => {
  const app = await page(t, 'workspace', {
    subjects: [{ id: 'web', subjectName: 'Web Technology' }],
    notes: [1, 2, 3, 4, 5, 6].map((number) => ({
      id: `n${number}`,
      title: number === 6 ? '<script>Unsafe()</script>' : `Note ${number}`,
      content: '<img src=x> useful content',
      subjectId: 'web',
      updatedAt: stamp(number)
    })),
    flashcards: [
      {
        id: 'c1',
        question: 'Question 1',
        subjectId: 'web',
        revisionStatus: 'known',
        reviewCount: 8,
        updatedAt: stamp(8)
      },
      {
        id: 'c2',
        question: 'Question 2',
        subjectId: 'web',
        revisionStatus: 'new',
        reviewCount: 0,
        updatedAt: stamp(9)
      }
    ]
  });
  assert.equal(app.document.querySelector('#note-total').textContent, '6');
  assert.equal(app.document.querySelector('#card-total').textContent, '2');
  assert.equal(app.document.querySelector('#review-total').textContent, '1');
  assert.equal(app.document.querySelectorAll('#recent-notes a').length, 4);
  assert.match(app.document.querySelector('#recent-notes a').href, /note\.html\?id=n6/);
  assert.match(app.document.querySelector('#recent-cards a').href, /card=c2/);
  assert.equal(app.document.querySelector('#recent-notes script'), null);
  assert.equal(app.document.querySelector('#recent-notes img'), null);
  assert.equal(app.document.querySelector('#profile-form'), null);
  assert.match(app.document.querySelector('#home-greeting').textContent, /Lila/);
  app.errors.flashcards({ code: 'permission-denied' });
  assert.equal(app.document.querySelector('#card-total').textContent, '—');
  assert.equal(app.document.querySelector('#note-total').textContent, '6');
  app.leave();
  assert.equal(app.document.querySelector('#recent-notes').textContent, '');
});

test('Home empty states have zero stored records and no sample material', async (t) => {
  const app = await page(t, 'workspace');
  assert.equal(app.document.querySelector('#note-total').textContent, '0');
  assert.equal(app.document.querySelector('#card-total').textContent, '0');
  assert.match(app.document.querySelector('#recent-notes').textContent, /first note/);
  assert.equal(app.document.querySelectorAll('.recent-card').length, 0);
});

test('Profile loads account details, saves the name, and preserves failed edits', async (t) => {
  const app = await page(t, 'profile');
  const name = app.document.querySelector('#profile-name');
  assert.equal(name.value, 'Lila Student');
  assert.equal(app.document.querySelector('#avatar').getAttribute('href'), './profile.html');
  assert.equal(app.document.querySelector('nav a[href="./profile.html"]'), null);
  assert.match(app.document.querySelector('#profile-updated').textContent, /2026/);
  assert.equal(app.document.querySelector('#profile-email').readOnly, true);
  assert.match(app.document.querySelector('#profile-created').textContent, /2026/);
  name.value = 'New name';
  app.document
    .querySelector('#profile-form')
    .dispatchEvent(new app.window.Event('submit', { cancelable: true }));
  await tick();
  assert.deepEqual(app.calls[0], ['alice', 'New name']);
  assert.equal(
    app.document.querySelector('#profile-display-name').textContent,
    'New name'
  );
  app.profile.saveProfile = async () => {
    throw new Error('Save failed.');
  };
  name.value = 'Unsaved name';
  app.document
    .querySelector('#profile-form')
    .dispatchEvent(new app.window.Event('submit', { cancelable: true }));
  await tick();
  assert.equal(name.value, 'Unsaved name');
  assert.equal(app.document.querySelector('fieldset').disabled, false);
  assert.match(app.document.querySelector('#profile-message').textContent, /Save failed/);
  app.document.querySelector('button[type="reset"]').click();
  assert.equal(name.value, 'New name');
  assert.equal(app.document.querySelector('#profile-email').value, 'lila@example.test');
  assert.equal(app.document.querySelector('#profile-message').hidden, true);
});

test('Home shows saved banks and quiz scores from the student’s records', async (t) => {
  const { document } = await page(t, 'workspace', {
    pro: true,
    subjects: [{ id: 'web', subjectName: 'Web development' }],
    questionBanks: [
      { id: 'bank', title: 'Markup', subjectId: 'web', createdAt: stamp(10) }
    ],
    quizAttempts: [
      { id: 'attempt', bankTitle: 'Markup', correct: 2, total: 3, attemptedAt: stamp(11) }
    ]
  });
  assert.equal(document.querySelector('#bank-total').textContent, '1');
  assert.equal(document.querySelector('#attempt-total').textContent, '1');
  assert.match(document.querySelector('#recent-banks').textContent, /Web development/);
  assert.match(document.querySelector('#recent-banks a').href, /quiz.html\?bank=bank$/);
  assert.match(document.querySelector('#recent-attempts').textContent, /67%/);
});
