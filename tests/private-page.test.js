import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import * as ui from '../frontend/js/shared/ui.js';

const tick = () => new Promise(resolve => setImmediate(resolve));

async function page(t, options = {}) {
  const dom = new JSDOM(
    '<section id="boot"><h1 id="boot-title"></h1><p id="boot-message" hidden></p></section><div id="workspace" hidden><span id="avatar"></span><p id="page-message" hidden></p><div id="private-list"></div><button id="sign-out">Sign out</button></div>'
  );
  t.after(() => dom.window.close());
  const navigation = [];
  let authChange;
  let unsubscribeCount = 0;
  const user = options.user === null ? null : { uid: 'alice', displayName: 'Alice' };
  const auth = {
    async observeUser(callback) {
      authChange = callback;
      queueMicrotask(() => callback(user));
      return () => {
        unsubscribeCount++;
      };
    },
    async logout() {
      if (options.logout) await options.logout();
      authChange(null);
    }
  };
  const profile = {
    async loadProfile() {
      return options.profile ? options.profile() : { name: 'Alice' };
    }
  };
  const window = {
    addEventListener: (...args) => dom.window.addEventListener(...args),
    location: {
      replace(url) {
        navigation.push(url);
      },
      reload() {
        navigation.push('reload');
      }
    }
  };
  const context = vm.createContext({ window, document: dom.window.document });
  const dependencies = {
    '../../../api/auth.js': auth,
    '../../../api/profile.js': profile,
    './ui.js': ui
  };
  const module = new vm.SourceTextModule(
    await readFile(
      new URL('../frontend/js/shared/private-page.js', import.meta.url),
      'utf8'
    ),
    { context }
  );
  await module.link(name => {
    const values = dependencies[name];
    return new vm.SyntheticModule(
      Object.keys(values),
      function () {
        for (const [key, value] of Object.entries(values)) this.setExport(key, value);
      },
      { context }
    );
  });
  await module.evaluate();
  module.namespace.openPrivatePage(
    () => {
      dom.window.document.querySelector('#private-list').textContent =
        'Saved private note';
    },
    () => dom.window.document.querySelector('#private-list').replaceChildren()
  );
  await tick();
  return {
    dom,
    document: dom.window.document,
    navigation,
    emit: value => authChange(value),
    unsubscribed: () => unsubscribeCount
  };
}

test('logout hides and clears private content before the sign-out promise completes', async t => {
  let finish;
  const pending = new Promise(resolve => {
    finish = resolve;
  });
  const app = await page(t, { logout: () => pending });
  assert.equal(app.document.querySelector('#workspace').hidden, false);
  app.document.querySelector('#sign-out').click();
  assert.equal(app.document.querySelector('#workspace').hidden, true);
  assert.equal(app.document.querySelector('#private-list').textContent, '');
  finish();
  await tick();
  assert.ok(app.navigation.includes('./login.html'));
});

test('a history-cached private page remains hidden and reloads for authentication', async t => {
  const app = await page(t);
  app.dom.window.dispatchEvent(
    new app.dom.window.PageTransitionEvent('pagehide', { persisted: true })
  );
  assert.equal(app.document.querySelector('#workspace').hidden, true);
  assert.equal(app.document.querySelector('#private-list').textContent, '');
  assert.equal(app.unsubscribed(), 1);
  app.dom.window.dispatchEvent(
    new app.dom.window.PageTransitionEvent('pageshow', { persisted: true })
  );
  assert.ok(app.navigation.includes('reload'));
  assert.equal(app.document.querySelector('#workspace').hidden, true);
  const signedOut = await page(t, { user: null });
  assert.ok(signedOut.navigation.includes('./login.html'));
  assert.equal(signedOut.document.querySelector('#private-list').textContent, '');
});

test('a late profile response cannot repaint a signed-out page', async t => {
  let finish;
  const pending = new Promise(resolve => {
    finish = resolve;
  });
  const app = await page(t, { profile: () => pending });
  app.emit(null);
  finish({ name: 'Late name' });
  await tick();
  assert.equal(app.document.querySelector('#workspace').hidden, true);
  assert.notEqual(app.document.querySelector('#avatar').textContent, 'L');
});

test('failed sign-out restores the current session and displays an error', async t => {
  const app = await page(t, {
    logout: async () => {
      throw { code: 'auth/network-request-failed' };
    }
  });
  app.document.querySelector('#sign-out').click();
  await tick();
  assert.equal(app.document.querySelector('#workspace').hidden, false);
  assert.equal(
    app.document.querySelector('#private-list').textContent,
    'Saved private note'
  );
  assert.match(app.document.querySelector('#page-message').textContent, /connection/);
});
