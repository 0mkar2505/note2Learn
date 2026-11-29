import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { planLimits } from '../api/plan-limits.js';
import { JSDOM } from 'jsdom';
import * as formats from '../api/note-format.js';
import {
  fillNotePrint,
  studyPrintSource
} from '../frontend/js/shared/study-print.js';
import * as ui from '../frontend/js/shared/ui.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));

async function openNote(t, query, record) {
  const [html, quillSource, source] = await Promise.all([
    read('../frontend/note.html'),
    read('../node_modules/quill/dist/quill.js'),
    read('../frontend/js/pages/note.js')
  ]);
  const dom = new JSDOM(html, {
    url: 'http://localhost/note.html' + query,
    runScripts: 'outside-only'
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  window.document.execCommand = () => false;
  window.Range.prototype.getBoundingClientRect = () => new window.DOMRect();
  window.eval(quillSource);
  window.sessionStorage.setItem(
    'note2learn-new-note',
    JSON.stringify({
      uid: 'alice',
      title: 'SQL joins',
      subjectId: 'db'
    })
  );
  const calls = [];
  let printed;
  const visits = [];
  let failSave = true;
  const library = {
    readNote: async () => record,
    watch(_uid, _collection, change) {
      change([{ id: 'db', subjectName: 'Databases' }]);
      return () => {};
    },
    async saveNote(...args) {
      calls.push(args);
      if (failSave) throw new Error('Try again');
      return 'saved';
    }
  };
  const context = vm.createContext({
    document: window.document,
    location: window.location,
    URLSearchParams,
    window: {
      Quill: window.Quill,
      addEventListener: window.addEventListener.bind(window),
      sessionStorage: window.sessionStorage,
      confirm: () => true,
      location: { replace: url => visits.push(url) }
    }
  });
  const imports = {
    '../../../api/library.js': { library },
    '../../../api/plan-limits.js': { planLimits },
    '../../../api/billing.js': {
      billing: {
        watchSubscription(_uid, change) {
          change(null, false, 'free');
          return () => {};
        }
      }
    },
    '../../../api/note-format.js': formats,
    '../shared/study-print.js': {
      fillNotePrint,
      printStudyPdf(button, message, fill) {
        printed = new window.DOMParser().parseFromString(studyPrintSource, 'text/html');
        fill(printed);
      }
    },
    '../shared/ui.js': ui,
    '../shared/private-page.js': {
      openPrivatePage(ready, leave) {
        leave();
        ready({ uid: 'alice' });
      }
    }
  };
  const module = new vm.SourceTextModule(source, { context });
  await module.link(specifier => {
    const dependencies = Object.entries(imports[specifier]);
    return new vm.SyntheticModule(
      dependencies.map(([key]) => key),
      function () {
        for (const [key, value] of dependencies) this.setExport(key, value);
      },
      { context }
    );
  });
  await module.evaluate();
  await tick();
  const find = selector => window.document.querySelector(selector);
  return {
    find,
    calls,
    visits,
    window,
    printed: () => printed,
    allowSave: () => {
      failSave = false;
    },
    editor: window.Quill.find(find('#note-document')),
    async save() {
      find('#note-form').dispatchEvent(new window.Event('submit', { cancelable: true }));
      await tick();
    }
  };
}

test('new notes use the real rich-text editor and preserve changes when saving fails', async t => {
  const app = await openNote(t, '?new=1');
  assert.equal(app.find('#note-form').hidden, false);
  assert.equal(app.find('#document-title').value, 'SQL joins');
  assert.equal(app.find('#document-subject').value, 'db');
  assert.equal(app.find('#note-toolbar').hidden, false);
  assert.equal(app.find('.ql-image'), null);
  assert.equal(app.calls.length, 0);
  app.editor.setContents(
    [
      { insert: 'JOIN', attributes: { bold: true, color: '#9933ff', size: 'large' } },
      { insert: '\n', attributes: { header: 2 } },
      { insert: 'SELECT * FROM courses' },
      { insert: '\n', attributes: { 'code-block': 'plain' } }
    ],
    'user'
  );
  await app.save();
  assert.equal(app.find('#note-message').textContent, 'Try again');
  assert.match(app.editor.getText(), /SELECT \* FROM courses/);
  assert.equal(app.find('#save-note').disabled, false);
  assert.match(app.find('#note-character-count').textContent, /25,000 characters/);
  app.allowSave();
  await app.save();
  const [uid, note, id] = app.calls.at(-1);
  assert.equal(uid, 'alice');
  assert.equal(id, null);
  assert.equal(note.content, 'JOIN\nSELECT * FROM courses');
  assert.deepEqual(JSON.parse(note.richContent), [
    { insert: 'JOIN', attributes: { bold: true, color: '#9933ff', size: 'large' } },
    { insert: '\n', attributes: { header: 2 } },
    { insert: 'SELECT * FROM courses' },
    { insert: '\n', attributes: { 'code-block': 'plain' } }
  ]);
  assert.deepEqual(app.visits, ['./note.html?id=saved']);
  assert.equal(app.window.sessionStorage.getItem('note2learn-new-note'), null);
});

test('legacy plain text opens read-only and Cancel restores it after editing', async t => {
  const content = '<img src=x>\nSQL example\n';
  const app = await openNote(t, '?id=legacy', {
    title: 'PDF note',
    subjectId: 'db',
    content
  });
  assert.equal(app.find('#note-heading').textContent, 'PDF note');
  assert.equal(app.find('#note-subject-label').textContent, 'Databases');
  assert.equal(app.find('.ql-editor img'), null);
  assert.equal(app.editor.getText(), content + '\n');
  assert.equal(app.editor.isEnabled(), false);
  assert.equal(app.find('#note-toolbar').hidden, true);
  const edit = app.find('.note-header #edit-note');
  assert.equal(app.find('#note-reader-actions').hidden, false);
  const print = app.find('#print-note');
  assert.equal(edit.nextElementSibling, print);
  print.click();
  const pages = app.printed();
  assert.equal(pages.title, 'PDF note');
  assert.equal(pages.querySelector('header p').textContent, 'Databases');
  assert.equal(pages.querySelector('main img'), null);
  assert.match(pages.querySelector('main').textContent, /SQL example/);
  edit.click();
  assert.equal(app.find('#note-reader-actions').hidden, true);
  assert.equal(app.editor.isEnabled(), true);
  app.editor.setText('changed', 'user');
  app.find('#cancel-note').click();
  assert.equal(edit.hidden, false);
  assert.equal(app.editor.isEnabled(), false);
  assert.equal(app.editor.getText(), content + '\n');
  assert.equal(app.calls.length, 0);
});

test('reader discards invalid or mismatched formatting and uses the saved text', () => {
  const content = 'Read me';
  assert.deepEqual(
    formats.readNoteOps({
      content,
      richContent: '[{"insert":{"image":"x"}}]'
    }),
    [{ insert: 'Read me\n' }]
  );
  assert.deepEqual(
    formats.readNoteOps({
      content,
      richContent: '[{"insert":"Other text\n"}]'
    }),
    [{ insert: 'Read me\n' }]
  );
  assert.throws(() => formats.noteFromEditor([{ insert: { image: 'x' } }]), /Only text/);
});

test('formatting a selection keeps focus from scrolling the editor', async t => {
  const app = await openNote(t, '?new=1');
  assert.equal(app.find('#workspace').classList.contains('note-editing'), true);
  app.editor.setText('Keep this sentence selected.');
  app.editor.setSelection(0, 9, 'silent');
  let selectionScrolls = 0;
  app.editor.scrollSelectionIntoView = () => {
    selectionScrolls++;
  };

  app.find('#note-toolbar .ql-bold').click();
  assert.equal(app.editor.getFormat(0, 9).bold, true);
  assert.equal(app.editor.getSelection().length, 9);
  assert.equal(selectionScrolls, 0);

  app.find('#cancel-note').click();
  assert.deepEqual(app.visits, ['./notes.html']);
});
