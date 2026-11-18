import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

test('reorganized pages and modules load without exposing backend files', async t => {
  const serverPath = fileURLToPath(new URL('../backend/server.mjs', import.meta.url));
  const processHandle = spawn(process.execPath, [serverPath], {
    env: { ...process.env, PORT: '0' },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  });

  t.after(() => processHandle.kill());

  const address = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Preview did not start.')), 10000);
    processHandle.once('error', error => {
      clearTimeout(timeout);
      reject(error);
    });
    processHandle.once('exit', code => {
      clearTimeout(timeout);
      reject(new Error(`Preview stopped with code ${code}.`));
    });
    processHandle.stdout.on('data', chunk => {
      const match = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/);
      if (match) {
        clearTimeout(timeout);
        resolve(match[0]);
      }
    });
  });

  for (const name of [
    'index',
    'login',
    'profile',
    'subjects',
    'notes',
    'flashcards',
    'revision',
    'blueprints'
  ]) {
    const pageURL = `${address}/${name}.html`;
    const response = await fetch(pageURL);
    assert.equal(response.status, 200, pageURL);
    const document = new JSDOM(await response.text(), { url: pageURL });
    for (const element of document.window.document.querySelectorAll(
      '[src], link[href]'
    )) {
      const value = element.getAttribute('src') || element.getAttribute('href');
      const assetURL = new URL(value, pageURL);
      if (assetURL.origin !== address) continue;
      assert.equal((await fetch(assetURL)).status, 200, assetURL.href);
    }
    document.window.close();
  }

  for (const pathname of [
    '/api/firebase.js',
    '/api/auth.js',
    '/api/profile.js',
    '/api/library.js',
    '/api/library-model.js',
    '/api/flashcards.js',
    '/js/shared/private-page.js',
    '/js/import/blueprints.js'
  ]) {
    const response = await fetch(address + pathname);
    assert.equal(response.status, 200, pathname);
    assert.match(response.headers.get('content-type'), /javascript/);
    const source = await response.text();
    for (const match of source.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
      if (!match[1].startsWith('.')) continue;
      const dependency = new URL(match[1], address + pathname);
      assert.equal((await fetch(dependency)).status, 200, dependency.href);
    }
  }

  for (const pathname of [
    '/backend/server.mjs',
    '/backend/firestore.rules',
    '/backend/firebase.emulators.json',
    '/tests/foundation.test.js',
    '/package.json',
    '/PROJECT_MEMORY.md',
    '/api/%2e%2e%2fbackend%2fserver.mjs'
  ]) {
    assert.equal((await fetch(address + pathname)).status, 404, pathname);
  }

  assert.equal((await fetch(address + '/login.html', { method: 'POST' })).status, 405);
});
