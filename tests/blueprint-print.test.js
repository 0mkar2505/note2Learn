import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { openPrintFrame } from '../frontend/js/shared/print-frame.js';
import { blueprints } from '../frontend/js/import/blueprints.js';

const source = (
  await readFile(new URL('../frontend/js/pages/blueprints.js', import.meta.url), 'utf8')
).replace(/^import .*;\r?\n/gm, '');

function page(t, theme, fails = false) {
  const dom = new JSDOM(
    `<html data-theme="${theme}"><body>
    <button data-theme-toggle aria-checked="${theme === 'dark'}"></button>
    <select id="blueprint-format"><option value="combined">Combined</option><option value="answers">Answers</option></select>
    <p id="blueprint-message"></p><h2 id="sample-title"></h2>
    <span id="sample-kind"></span><pre id="sample-content"></pre>
    <button id="print-example">Print</button><button id="copy-example">Copy</button>
    </body></html>`,
    { url: 'http://localhost/blueprints.html', runScripts: 'outside-only' }
  );
  t.after(() => dom.window.close());
  const window = dom.window;
  window.localStorage.setItem('note2learn-theme', theme);
  window.blueprints = blueprints;
  window.openPrintFrame = openPrintFrame;
  window.showMessage = (element, text) => {
    element.textContent = text;
  };
  let parentPrints = 0;
  let childPrints = 0;
  window.print = () => {
    parentPrints++;
  };
  let loaded;
  const create = window.document.createElement.bind(window.document);
  window.document.createElement = (tag) => {
    const element = create(tag);
    if (tag === 'iframe') {
      const listen = element.addEventListener.bind(element);
      element.addEventListener = (type, callback, options) => {
        if (type === 'load') loaded = callback;
        else listen(type, callback, options);
      };
    }
    return element;
  };
  const append = window.document.body.append.bind(window.document.body);
  window.document.body.append = (frame) => {
    append(frame);
    frame.contentDocument.body.innerHTML = '<p></p><h1></h1><pre></pre>';
    frame.contentWindow.focus = () => {};
    frame.contentWindow.print = () => {
      childPrints++;
      if (fails) throw new Error('Print unavailable');
    };
    loaded();
  };
  window.eval(source);
  return { window, prints: () => [parentPrints, childPrints] };
}

for (const theme of ['light', 'dark']) {
  test(`closing blueprint print preview preserves the ${theme} website theme`, async (t) => {
    const { window, prints } = page(t, theme);
    const document = window.document;
    const button = document.querySelector('#print-example');
    const switchBefore = document.querySelector('[data-theme-toggle]').outerHTML;
    const storageBefore = window.localStorage.getItem('note2learn-theme');
    for (const format of ['combined', 'answers']) {
      document.querySelector('#blueprint-format').value = format;
      button.click();
      const frame = document.querySelector('iframe');
      assert.ok(frame);
      assert.equal(
        frame.contentDocument.querySelector('pre').textContent,
        blueprints[format].text
      );
      assert.match(frame.srcdoc, /color-scheme: light/);
      assert.doesNotMatch(frame.srcdoc, /appearance\.css|data-theme/);
      assert.equal(button.disabled, true);
      frame.contentWindow.dispatchEvent(new frame.contentWindow.Event('afterprint'));
      await new Promise((resolve) => window.setTimeout(resolve, 5));
      assert.equal(document.querySelector('iframe'), null);
      assert.equal(button.disabled, false);
      assert.equal(document.documentElement.dataset.theme, theme);
      assert.equal(document.querySelector('[data-theme-toggle]').outerHTML, switchBefore);
      assert.equal(window.localStorage.getItem('note2learn-theme'), storageBefore);
    }
    assert.deepEqual(prints(), [0, 2]);
  });
}

test('a print failure releases the frame and keeps the theme and controls usable', (t) => {
  const { window, prints } = page(t, 'dark', true);
  window.document.querySelector('#print-example').click();
  assert.equal(window.document.querySelector('iframe'), null);
  assert.equal(window.document.querySelector('#print-example').disabled, false);
  assert.match(
    window.document.querySelector('#blueprint-message').textContent,
    /could not open/
  );
  assert.equal(window.document.documentElement.dataset.theme, 'dark');
  assert.deepEqual(prints(), [0, 1]);
});
