import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { blueprints } from '../frontend/js/import/blueprints.js';
import { showMessage } from '../frontend/js/shared/ui.js';
import { notePdfBlocks } from '../frontend/js/shared/study-pdf.js';

async function source(path) {
  const js = await readFile(new URL(path, import.meta.url), 'utf8');
  return js.replace(/^import .*;\r?\n/gm, '');
}

const shared = (await source('../frontend/js/shared/study-pdf.js'))
  .replaceAll('export ', '')
  .replace('import.meta.url', 'location.href');
const page = await source('../frontend/js/pages/blueprints.js');
const markup = await readFile(
  new URL('../frontend/blueprints.html', import.meta.url),
  'utf8'
);
const tick = () => new Promise(resolve => setImmediate(resolve));

for (const theme of ['light', 'dark']) {
  test('blueprint PDF downloads preserve the ' + theme + ' theme', async t => {
    const dom = new JSDOM(markup, {
      url: 'http://localhost/blueprints.html',
      runScripts: 'outside-only'
    });
    t.after(() => dom.window.close());
    const { window } = dom;
    const { document } = window;
    const downloads = [];
    let blocked = true;
    Object.assign(window, {
      blueprints,
      showMessage,
      print() {
        throw Error('Unexpected print dialog');
      }
    });
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem('note2learn-theme', theme);
    window.pdfMake = {
      createPdf(definition) {
        return {
          async download(filename) {
            downloads.push({ definition, filename });
          }
        };
      }
    };
    document.head.append = script => {
      if (blocked) script.onerror();
      else script.onload();
    };
    window.eval(shared + '\n' + page);
    const button = document.querySelector('#download-example');
    button.click();
    await tick();
    assert.match(
      document.querySelector('#blueprint-message').textContent,
      /Could not download/
    );
    assert.equal(button.disabled, false);
    blocked = false;
    for (const format of ['combined', 'questions', 'answers']) {
      document.querySelector('#blueprint-format').value = format;
      button.click();
      assert.equal(button.disabled, true);
      await tick();
      assert.equal(button.disabled, false);
      assert.equal(
        downloads.at(-1).definition.content.at(-1).text,
        blueprints[format].text
      );
      assert.match(downloads.at(-1).filename, /\.pdf$/);
    }
    assert.equal(document.querySelector('iframe'), null);
    assert.equal(document.documentElement.dataset.theme, theme);
    assert.equal(window.localStorage.getItem('note2learn-theme'), theme);
  });
}

test('note PDF blocks preserve saved styles, grouped lists, and line breaks', () => {
  const blocks = notePdfBlocks([
    { insert: 'Joins', attributes: { bold: true } },
    { insert: '\n', attributes: { header: 1 } },
    { insert: 'Left\nInner\n', attributes: { list: 'ordered' } },
    { insert: '  SELECT 1;\n', attributes: { 'code-block': 'plain' } }
  ]);
  assert.deepEqual(blocks[0], {
    text: [{ text: 'Joins', bold: true }],
    style: 'heading1'
  });
  assert.deepEqual(
    blocks[1].ol.map(row => row.text[0].text),
    ['Left', 'Inner']
  );
  assert.deepEqual(blocks[2], { text: [{ text: '  SELECT 1;' }], style: 'code' });
});
