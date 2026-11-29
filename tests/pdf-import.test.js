import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import * as pairs from '../api/question-pairs.js';
import * as cleanupFormat from '../api/pdf-cleanup-format.js';
import { planLimits } from '../api/plan-limits.js';
import { noteFormats, noteFromEditor } from '../api/note-format.js';
import * as ui from '../frontend/js/shared/ui.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { blueprints } from '../frontend/js/import/blueprints.js';
import { duplicateNumbers, pairIssue, readQuestionPairs } from '../api/question-pairs.js';
import { pageText } from '../frontend/js/import/pdf-text.js';

test('the blueprint examples parse and match even when answers are reordered', () => {
  const combined = readQuestionPairs(blueprints.combined.text).rows;
  const reversed = blueprints.answers.text.split('\n\n').reverse().join('\n\n');
  const separate = readQuestionPairs(blueprints.questions.text, reversed).rows;
  assert.deepEqual(separate, combined);
  assert.ok(combined.length > 0);
  assert.ok(combined.every(row => !pairIssue(row, duplicateNumbers(combined))));
});

test('duplicate and orphan answers stay editable and cannot be saved as valid pairs', () => {
  const { rows, unmatchedText } = readQuestionPairs(
    'Intro\nQ1. A question\nQ2. An unanswered question',
    'A1. First possible answer\nA1. Duplicate answer\nA3. Orphan answer'
  );
  assert.deepEqual(unmatchedText, ['Intro']);
  assert.deepEqual(
    rows.map(row => row.answer),
    ['', '', 'First possible answer', 'Duplicate answer', 'Orphan answer']
  );
  assert.ok(rows.every(row => pairIssue(row, duplicateNumbers(rows))));
});

test('PDF.js reads a real PDF and retains the question and answer lines', async () => {
  const stream =
    'BT /F1 12 Tf 50 700 Td (Q1. [Short answer] What is HTML?) Tj 0 -20 Td (Answer: A markup language.) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream'
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(pdf.length);
    pdf += index + 1 + ' 0 obj\n' + object + '\nendobj\n';
  }
  const start = pdf.length;
  pdf += 'xref\n0 6\n0000000000 65535 f \n';
  for (const offset of offsets.slice(1))
    pdf += String(offset).padStart(10, '0') + ' 00000 n \n';
  pdf += 'trailer << /Size 6 /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF';
  const task = getDocument({ data: new TextEncoder().encode(pdf), useSystemFonts: true });
  try {
    const document = await task.promise;
    const page = await document.getPage(1);
    const content = await page.getTextContent();
    const { rows } = readQuestionPairs(pageText(content.items));
    assert.deepEqual(rows, [
      {
        number: '1',
        kind: 'Short answer',
        question: 'What is HTML?',
        answer: 'A markup language.'
      }
    ]);
  } finally {
    await task.destroy();
  }
});

test('the importer previews notes and retries unfinished cards before opening Flashcards', async () => {
  async function open(search, plan = false, autoExtract = true) {
    const tier = plan === true ? 'pro' : plan || 'free';
    const html = await readFile(
      new URL('../frontend/pdf-import.html', import.meta.url),
      'utf8'
    );
    const script = await readFile(
      new URL('../frontend/js/pages/pdf-import.js', import.meta.url),
      'utf8'
    );
    const dom = new JSDOM(html, {
      url: 'https://note2learn.test/pdf-import.html' + search,
      runScripts: 'outside-only'
    });
    const w = dom.window;
    if (search.includes('mode=notes')) {
      w.document.execCommand = () => false;
      w.eval(
        await readFile(
          new URL('../node_modules/quill/dist/quill.js', import.meta.url),
          'utf8'
        )
      );
    }
    const find = id => w.document.getElementById(id);
    const noteCalls = [];
    const navigations = [];
    let failNoteSave = false;
    const cardCalls = [];
    const extractedFiles = [];
    let failCleanup = true;
    let ready;
    let leave;
    let subjectError;
    let failSecond = true;
    Object.assign(w, {
      planLimits,
      ...pairs,
      ...ui,
      ...cleanupFormat,
      noteFromEditor,
      noteFormats,
      AbortSignal,
      confirm: () => true,
      async fetch(url, options) {
        if (url === '/api/generate-flashcards') {
          assert.equal(options.headers.Authorization, 'Bearer firebase-token');
          assert.equal(JSON.parse(options.body).text, find('flashcard-notes').value);
          return failCleanup
            ? Response.json({ error: 'Groq is busy.' }, { status: 429 })
            : Response.json({
                rows: [
                  {
                    number: '1',
                    kind: 'Short answer',
                    question: 'What does a join do?',
                    answer: 'It combines rows.'
                  }
                ]
              });
        }
        assert.equal(url, '/api/pdf-cleanup');
        assert.equal(options.headers.Authorization, 'Bearer firebase-token');
        const { text, mode } = JSON.parse(options.body);
        const original = find('original-pdf-text').value;
        assert.equal(text, original || find('extracted-text').value);
        assert.equal(mode, find('cleanup-mode').value);
        return failCleanup
          ? Response.json({ error: 'Groq is busy.' }, { status: 429 })
          : Response.json({
              text:
                mode === 'context'
                  ? '# Cleaned heading\n- Example\n## AI-added study context\n- Additional example'
                  : '# Cleaned heading\n---\n- **Example**\n' +
                    String.fromCharCode(96).repeat(3) +
                    'sql\nSELECT * FROM Emp;\n' +
                    String.fromCharCode(96).repeat(3)
            });
      },
      openPrivatePage(onReady, onLeave) {
        ready = onReady;
        leave = onLeave;
      },
      library: {
        watch(uid, name, received, onError) {
          subjectError = onError;
          received([{ id: 'science', subjectName: 'Science' }]);
          return () => {};
        },
        async saveNote(uid, values) {
          noteCalls.push(values);
          if (failNoteSave) throw new Error('Save failed');
          return 'note123';
        }
      },
      flashcards: {
        async saveImported(uid, values, id) {
          cardCalls.push({ ...values, id });
          if (cardCalls.length === 2 && failSecond) {
            failSecond = false;
            throw new Error('Connection lost');
          }
          return id;
        }
      },
      billing: {
        watchSubscription(uid, onChange) {
          onChange(null, tier !== 'free', tier);
          return () => {};
        }
      },
      questionBanks: {
        async list() {
          return [];
        }
      },
      async extractPdf(file) {
        extractedFiles.push(file.name);
        if (file.name === 'Questions.pdf')
          return { text: 'Q1. What is a join?', emptyPages: [] };
        if (file.name === 'Answers.pdf')
          return { text: 'A1. It combines rows.', emptyPages: [] };
        return {
          text: 'Q1. First question\nAnswer: First answer\nQ2. Second question\nAnswer: Second answer',
          emptyPages: []
        };
      }
    });
    const tick = () => new Promise(resolve => setImmediate(resolve));
    const run = new w.Function('window', script.slice(script.indexOf('const params')));
    run({
      Quill: w.Quill,
      confirm: w.confirm,
      addEventListener: w.addEventListener.bind(w),
      location: {
        assign(href) {
          const leaveEvent = new w.Event('beforeunload', { cancelable: true });
          w.dispatchEvent(leaveEvent);
          assert.equal(leaveEvent.defaultPrevented, false);
          navigations.push(href);
        }
      }
    });
    leave();
    ready({ uid: 'student', getIdToken: async () => 'firebase-token' });
    Object.defineProperty(find('primary-pdf'), 'files', {
      value: [{ name: 'Sample.pdf' }]
    });
    find('primary-pdf').dispatchEvent(new w.Event('input'));
    if (autoExtract && !search.includes('source=notes')) find('extract-pdfs').click();
    await tick();
    return {
      dom,
      find,
      tick,
      noteCalls,
      navigations,
      failNoteSave(value) {
        failNoteSave = value;
      },
      cardCalls,
      extractedFiles,
      leave,
      subjectError,
      allowCleanup: () => {
        failCleanup = false;
      }
    };
  }

  const note = await open('?mode=notes&subject=science');
  assert.equal(note.find('import-guide').hidden, true);
  try {
    assert.equal(note.find('library-status').textContent, 'Library connected');
    assert.equal(note.find('library-status').dataset.connected, 'true');
    assert.equal(note.find('primary-pdf-name').textContent, 'Sample.pdf');
    assert.equal(note.find('import-preview').hidden, false);
    assert.equal(note.noteCalls.length, 0);
    assert.deepEqual(note.navigations, []);
    assert.equal(note.find('clean-pdf').disabled, false);
    assert.equal(note.find('cleanup-mode').options[1].disabled, true);
    note.find('extracted-text').value = 'Reviewed note text';
    note.failNoteSave(true);
    note.find('save-import').click();
    await note.tick();
    assert.deepEqual(note.navigations, []);
    assert.equal(note.find('extracted-text').value, 'Reviewed note text');
    assert.match(note.find('page-message').textContent, /Save failed/);
    note.failNoteSave(false);
    note.find('save-import').click();
    await note.tick();
    assert.equal(note.noteCalls[0].content, 'Reviewed note text');
    assert.equal(note.find('primary-pdf-name').textContent, 'Drop a PDF here');
    assert.equal(note.noteCalls[0].subjectId, 'science');
    assert.deepEqual(note.navigations, ['./note.html?id=note123']);
    note.subjectError({ code: 'unavailable' });
    assert.equal(note.find('library-status').textContent, 'Library unavailable');
    assert.equal(note.find('library-status').dataset.connected, 'false');
    note.leave();
    assert.match(note.find('library-status').textContent, /Connecting library/);
  } finally {
    note.dom.window.close();
  }
  const cleaned = await open('?mode=notes&subject=science', 'max');
  try {
    const raw = cleaned.find('extracted-text').value;
    const mode = cleaned.find('cleanup-mode');
    assert.equal(mode.value, 'format');
    mode.value = 'clarify';
    mode.dispatchEvent(new cleaned.dom.window.Event('change'));
    assert.match(cleaned.find('cleanup-mode-help').textContent, /simpler language/);
    cleaned.find('clean-pdf').click();
    await cleaned.tick();
    assert.match(cleaned.find('page-message').textContent, /Groq is busy/);
    assert.equal(cleaned.find('extracted-text').value, raw);
    cleaned.allowCleanup();
    cleaned.find('clean-pdf').click();
    await cleaned.tick();
    assert.equal(cleaned.find('note-cleanup').hidden, false);
    assert.equal(cleaned.find('original-pdf-text').value, raw);
    const editor = cleaned.dom.window.Quill.find(cleaned.find('cleaned-note-document'));
    assert.equal(cleaned.find('raw-preview').hidden, true);
    assert.equal(cleaned.find('cleaned-note-preview').hidden, false);
    assert.equal(editor.root.querySelector('h1').textContent, 'Cleaned heading');
    assert.equal(editor.root.querySelector('strong').textContent, 'Example');
    assert.equal(
      editor.root.querySelector('.ql-code-block').textContent,
      'SELECT * FROM Emp;'
    );
    assert.doesNotMatch(editor.root.textContent, /---|\*\*|#{1,3}/);
    editor.setText('A local edit to discard', 'user');
    mode.value = 'context';
    cleaned.find('clean-pdf').click();
    await cleaned.tick();
    assert.match(editor.getText(), /AI-added study context/);
    assert.equal(cleaned.find('original-pdf-text').value, raw);
    cleaned.find('restore-pdf-text').click();
    assert.equal(cleaned.find('extracted-text').value, raw);
    mode.value = 'format';
    cleaned.find('clean-pdf').click();
    await cleaned.tick();
    editor.insertText(editor.getLength() - 1, '\nReviewed.', 'user');
    editor.formatLine(editor.getLength() - 2, 1, 'code-block', false, 'user');
    cleaned.find('save-import').click();
    await cleaned.tick();
    assert.equal(
      cleaned.noteCalls[0].content,
      'Cleaned heading\nExample\nSELECT * FROM Emp;\nReviewed.'
    );
    assert.match(cleaned.noteCalls[0].richContent, /"header":1/);
    assert.deepEqual(cleaned.navigations, ['./note.html?id=note123']);
  } finally {
    cleaned.dom.window.close();
  }
  const generated = await open('?source=notes&subject=science', true);
  assert.equal(generated.find('import-guide').hidden, true);
  try {
    assert.equal(generated.find('pdf-source-panel').hidden, true);
    const text = generated.find('flashcard-notes');
    text.value = 'A join combines rows.';
    text.dispatchEvent(new generated.dom.window.Event('input'));
    generated.find('generate-flashcards').click();
    await generated.tick();
    assert.match(generated.find('page-message').textContent, /Groq is busy/);
    assert.equal(text.value, 'A join combines rows.');
    assert.equal(generated.find('import-preview').hidden, true);
    generated.allowCleanup();
    generated.find('generate-flashcards').click();
    await generated.tick();
    assert.equal(generated.find('import-preview').hidden, false);
    assert.equal(generated.cardCalls.length, 0);
    const answer = generated.find('pair-list').querySelectorAll('textarea')[1];
    answer.value = 'It combines rows from related tables.';
    answer.dispatchEvent(new generated.dom.window.Event('input'));
    generated.find('save-import').click();
    await generated.tick();
    assert.equal(generated.cardCalls[0].answer, 'It combines rows from related tables.');
    assert.equal(generated.cardCalls[0].subjectId, 'science');
    assert.deepEqual(generated.navigations, ['./flashcards.html?subject=science']);
  } finally {
    generated.dom.window.close();
  }
  const dropped = await open('?from=revision&subject=science', false, false);
  try {
    const { window } = dropped.dom;
    const format = dropped.find('import-format');
    format.value = 'separate';
    format.dispatchEvent(new window.Event('change'));
    const eventFor = (type, files) => {
      const event = new window.Event(type, { cancelable: true });
      Object.defineProperty(event, 'dataTransfer', {
        value: { types: ['Files'], files, dropEffect: 'none' }
      });
      return event;
    };
    const questions = dropped.find('primary-pdf').closest('.pdf-dropzone');
    const answers = dropped.find('answer-pdf').closest('.pdf-dropzone');
    assert.equal(dropped.find('second-file').hidden, false);
    assert.equal(dropped.find('extract-pdfs').disabled, true);
    const drag = eventFor('dragover', []);
    questions.dispatchEvent(drag);
    assert.equal(drag.defaultPrevented, true);
    assert.equal(questions.hasAttribute('data-dragging'), true);
    questions.dispatchEvent(eventFor('drop', [{ name: 'Questions.pdf' }]));
    assert.equal(questions.hasAttribute('data-dragging'), false);
    assert.equal(dropped.find('primary-pdf-name').textContent, 'Questions.pdf');
    answers.dispatchEvent(eventFor('drop', [{ name: 'Answers.txt' }]));
    assert.match(dropped.find('page-message').textContent, /one PDF/);
    assert.equal(dropped.find('extract-pdfs').disabled, true);
    answers.dispatchEvent(eventFor('drop', [{ name: 'Answers.pdf' }]));
    assert.equal(dropped.find('answer-pdf-name').textContent, 'Answers.pdf');
    assert.equal(dropped.find('extract-pdfs').disabled, false);
    dropped.find('extract-pdfs').click();
    await dropped.tick();
    assert.deepEqual(dropped.extractedFiles, ['Questions.pdf', 'Answers.pdf']);
    const pair = dropped.find('pair-list').querySelectorAll('textarea');
    assert.equal(pair[0].value, 'What is a join?');
    assert.equal(pair[1].value, 'It combines rows.');
    dropped.leave();
    assert.equal(dropped.find('answer-pdf-name').textContent, 'Drop a PDF here');
  } finally {
    dropped.dom.window.close();
  }

  const manyPairs = Array.from(
    { length: 75 },
    (_, index) => 'Q' + (index + 1) + '. Question ' + index + '?\nAnswer: Answer ' + index
  );
  for (const [tier, limit] of [
    ['free', 25],
    ['pro', 50],
    ['max', 75]
  ]) {
    const run = await open('?from=revision&subject=science', tier);
    try {
      const source = run.find('extracted-text');
      source.value = manyPairs.join('\n');
      run.find('match-pairs').click();
      assert.match(
        run.find('pair-summary').textContent,
        new RegExp(limit + ' flashcards')
      );
      assert.equal(run.find('save-import').disabled, tier !== 'max');
      assert.equal(run.find('save-bank').disabled, true);
      source.value = manyPairs.slice(0, limit).join('\n');
      run.find('match-pairs').click();
      assert.equal(run.find('save-import').disabled, false);
    } finally {
      run.dom.window.close();
    }
  }

  const cards = await open('?from=revision&subject=science');
  assert.equal(cards.find('import-guide').hidden, false);
  assert.equal(cards.find('import-guide').getAttribute('href'), './blueprints.html');
  try {
    assert.equal(cards.cardCalls.length, 0);
    const actions = cards.find('import-actions');
    assert.equal(actions.classList.contains('import-actions-sticky'), true);
    assert.equal(actions.nextElementSibling, cards.find('pair-preview'));
    assert.equal(actions.contains(cards.find('save-bank')), true);
    assert.equal(actions.contains(cards.find('save-import')), true);
    assert.equal(cards.find('save-bank').disabled, true);
    assert.equal(cards.find('open-bank').hidden, true);
    assert.equal(cards.find('bank-plans').hidden, false);
    cards.find('save-import').click();
    await cards.tick();
    assert.match(cards.find('page-message').textContent, /1 of 2/);
    assert.deepEqual(cards.navigations, []);
    cards.find('save-import').click();
    await cards.tick();
    assert.deepEqual(
      cards.cardCalls.map(card => card.question),
      ['First question', 'Second question', 'Second question']
    );
    assert.equal(cards.cardCalls[1].id, cards.cardCalls[2].id);
    assert.deepEqual(cards.navigations, ['./flashcards.html?subject=science']);
    cards.leave();
    assert.equal(cards.find('pair-list').children.length, 0);
    assert.equal(cards.find('import-result').hidden, true);
  } finally {
    cards.dom.window.close();
  }
});
