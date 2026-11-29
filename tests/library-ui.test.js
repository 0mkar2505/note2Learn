import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import * as model from '../api/library-model.js';
import * as ui from '../frontend/js/shared/ui.js';

const tick = () => new Promise(resolve => setImmediate(resolve));
const stamp = value => ({
  toMillis: () => value,
  toDate: () => new Date(value)
});

async function page(t, name, fixtures = {}) {
  const dom = new JSDOM(
    await readFile(new URL(`../frontend/${name}.html`, import.meta.url), 'utf8'),
    { url: fixtures.url || `http://localhost/${name}.html` }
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
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.confirm = () => true;
  const records = {
    subjects: fixtures.subjects || [],
    notes: fixtures.notes || []
  };
  const watchers = {};
  const errors = {};
  const calls = [];
  const library = {
    watch(uid, collection, onChange, onError) {
      watchers[collection] = onChange;
      errors[collection] = onError;
      queueMicrotask(() => onChange(records[collection]));
      return () => {};
    },
    async saveNote(...args) {
      calls.push(['saveNote', ...args]);
    },
    async saveSubject(...args) {
      calls.push(['saveSubject', ...args]);
    },
    async deleteNote(...args) {
      calls.push(['deleteNote', ...args]);
    },
    async deleteSubject(...args) {
      calls.push(['deleteSubject', ...args]);
    }
  };
  let leave;
  const privatePage = {
    openPrivatePage(ready, onLeave) {
      leave = onLeave;
      ready({ uid: 'alice' });
    }
  };
  const navigations = [];
  const context = vm.createContext({
    window: {
      sessionStorage: window.sessionStorage,
      confirm: window.confirm,
      addEventListener: window.addEventListener.bind(window),
      location: {
        assign: path => navigations.push(path),
        replace: path => navigations.push(path)
      }
    },
    document,
    URLSearchParams,
    location: window.location,
    Intl,
    console
  });
  const dependencies = {
    '../../../api/library.js': { library },
    '../../../api/library-model.js': model,
    '../shared/ui.js': ui,
    '../shared/private-page.js': privatePage
  };
  const module = new vm.SourceTextModule(
    await readFile(new URL('../frontend/js/pages/library.js', import.meta.url), 'utf8'),
    { context }
  );
  await module.link(specifier => {
    const exports = dependencies[specifier];
    assert.ok(exports, `Unexpected dependency: ${specifier}`);
    return new vm.SyntheticModule(
      Object.keys(exports),
      function () {
        for (const [key, value] of Object.entries(exports)) this.setExport(key, value);
      },
      { context }
    );
  });
  await module.evaluate();
  await tick();
  const input = (selector, value) => {
    const field = document.querySelector(selector);
    field.value = value;
    field.dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  return {
    document,
    window,
    calls,
    navigations,
    watchers,
    errors,
    library,
    leave: () => leave(),
    input
  };
}

test('notes render hostile-looking content as text, link to the reader, search, and filter', async t => {
  const app = await page(t, 'notes', {
    subjects: [
      { id: 'web', subjectName: 'Web', noteCount: 1 },
      { id: 'java', subjectName: 'Java', noteCount: 1 }
    ],
    notes: [
      {
        id: 'one',
        subjectId: 'web',
        title: '<script>Bad()</script>',
        content: '<img src=x onerror=Bad()>\nDeep searchable text',
        updatedAt: stamp(1)
      },
      {
        id: 'two',
        subjectId: 'java',
        title: 'Threads',
        content: 'Synchronization',
        updatedAt: stamp(2)
      }
    ]
  });
  assert.equal(app.document.querySelectorAll('.library-card').length, 2);
  assert.equal(app.document.querySelector('#library-list script'), null);
  assert.equal(app.document.querySelector('#library-list img'), null);
  const note = [...app.document.querySelectorAll('.note-title')].find(link =>
    link.textContent.includes('<script>')
  );
  assert.match(note.href, /note\.html\?id=one$/);
  app.input('#library-search', 'deep searchable');
  assert.equal(app.document.querySelectorAll('.library-card').length, 1);
  app.input('#library-search', '');
  const filter = app.document.querySelector('#subject-filter');
  filter.value = 'java';
  filter.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  assert.equal(app.document.querySelectorAll('.library-card').length, 1);
  assert.equal(app.document.querySelector('.note-title').textContent, 'Threads');
});

test('New note passes its title and subject to the full editor without saving', async t => {
  const app = await page(t, 'notes', {
    subjects: [{ id: 'web', subjectName: 'Web', noteCount: 0 }]
  });
  app.document.querySelector('#new-item').click();
  assert.equal(app.document.querySelector('#editor-dialog').open, true);
  assert.equal(app.document.querySelector('#note-content'), null);
  app.input('#note-title', 'HTTP');
  app.input('#note-subject', 'web');
  app.document
    .querySelector('#editor-form')
    .dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await tick();
  assert.equal(app.calls.length, 0);
  assert.deepEqual(app.navigations, ['./note.html?new=1']);
  assert.deepEqual(JSON.parse(app.window.sessionStorage.getItem('note2learn-new-note')), {
    uid: 'alice',
    title: 'HTTP',
    subjectId: 'web'
  });
});

test('subject deletion is blocked while nonempty and otherwise requires confirmation', async t => {
  const app = await page(t, 'subjects', {
    subjects: [
      {
        id: 'full',
        subjectName: 'Full',
        description: '',
        noteCount: 1,
        updatedAt: stamp(1)
      },
      {
        id: 'cards',
        subjectName: 'Cards',
        description: '',
        noteCount: 0,
        flashcardCount: 1,
        updatedAt: stamp(2)
      },
      {
        id: 'empty',
        subjectName: 'Empty',
        description: '',
        noteCount: 0,
        updatedAt: stamp(2)
      }
    ]
  });
  app.document.querySelector('[aria-label="Delete Full"]').click();
  assert.equal(app.document.querySelector('#delete-dialog').open, false);
  assert.match(app.document.querySelector('#page-message').textContent, /Move or delete/);
  app.document.querySelector('[aria-label="Delete Cards"]').click();
  assert.equal(app.document.querySelector('#delete-dialog').open, false);
  assert.match(app.document.querySelector('#page-message').textContent, /flashcards/);
  app.document.querySelector('[aria-label="Delete Empty"]').click();
  assert.equal(app.calls.length, 0);
  assert.equal(app.document.querySelector('#delete-dialog').open, true);
  app.document.querySelector('#confirm-delete').click();
  await tick();
  assert.equal(app.calls[0][0], 'deleteSubject');
  assert.equal(app.calls[0][2], 'empty');
  assert.equal(app.calls[0][3], 2);
});

test('permission failures stay visible when another subscription delivers, and leaving clears private cards', async t => {
  const app = await page(t, 'notes', {
    subjects: [{ id: 'web', subjectName: 'Web', noteCount: 0 }]
  });
  app.errors.notes({ code: 'permission-denied' });
  app.watchers.subjects([{ id: 'web', subjectName: 'Web', noteCount: 0 }]);
  assert.equal(app.document.querySelector('#new-item').disabled, true);
  assert.match(app.document.querySelector('#library-status').textContent, /attention/);
  assert.match(
    app.document.querySelector('#page-message').textContent,
    /updated firestore.rules/
  );
  app.leave();
  assert.equal(app.document.querySelector('#library-list').children.length, 0);
});

test('a legacy recent-note link redirects to the full reader', async t => {
  const app = await page(t, 'notes', {
    url: 'http://localhost/notes.html?note=selected',
    subjects: [{ id: 'web', subjectName: 'Web', noteCount: 1 }],
    notes: [
      {
        id: 'selected',
        title: 'Selected note',
        content: 'The complete selected content.',
        subjectId: 'web',
        updatedAt: stamp(1)
      }
    ]
  });
  assert.deepEqual(app.navigations, ['./note.html?id=selected']);
});
