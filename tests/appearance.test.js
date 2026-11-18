import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { fadeIn } from '../frontend/js/shared/ui.js';

const source = await readFile(
  new URL('../frontend/js/shared/appearance.js', import.meta.url),
  'utf8'
);

function page(t, saved = null, blockedStorage = false) {
  const dom = new JSDOM(
    '<main><button data-theme-toggle role="switch" aria-checked="false">Dark mode</button></main>',
    {
      url: 'http://localhost/',
      runScripts: 'outside-only'
    }
  );
  t.after(() => dom.window.close());
  if (saved) dom.window.localStorage.setItem('note2learn-theme', saved);
  if (blockedStorage)
    Object.defineProperty(dom.window, 'localStorage', {
      get() {
        throw new Error('Storage blocked');
      }
    });
  dom.window.eval(source);
  dom.window.document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
  return dom.window;
}

test('theme is restored before page setup and toggles persist across pages', t => {
  const first = page(t, 'dark');
  const button = first.document.querySelector('[data-theme-toggle]');
  assert.equal(first.document.documentElement.dataset.theme, 'dark');
  assert.equal(button.getAttribute('aria-checked'), 'true');
  button.click();
  assert.equal(first.document.documentElement.dataset.theme, 'light');
  assert.equal(first.localStorage.getItem('note2learn-theme'), 'light');
  const second = page(t, first.localStorage.getItem('note2learn-theme'));
  assert.equal(second.document.documentElement.dataset.theme, 'light');
  second.document.querySelector('[data-theme-toggle]').click();
  assert.equal(second.localStorage.getItem('note2learn-theme'), 'dark');
});

test('theme updates from another tab and works when browser storage is blocked', t => {
  const normal = page(t);
  normal.dispatchEvent(
    new normal.StorageEvent('storage', { key: 'note2learn-theme', newValue: 'dark' })
  );
  assert.equal(normal.document.documentElement.dataset.theme, 'dark');
  assert.equal(
    normal.document.querySelector('[data-theme-toggle]').getAttribute('aria-checked'),
    'true'
  );
  const blocked = page(t, null, true);
  blocked.document.querySelector('[data-theme-toggle]').click();
  assert.equal(blocked.document.documentElement.dataset.theme, 'dark');
});

test('tab fade respects reduced motion preferences', t => {
  const window = page(t);
  const main = window.document.querySelector('main');
  let animations = 0;
  main.animate = () => {
    animations++;
  };
  window.matchMedia = () => ({ matches: true });
  fadeIn(main);
  assert.equal(animations, 0);
  window.matchMedia = () => ({ matches: false });
  fadeIn(main);
  assert.equal(animations, 1);
});
