import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const outputRoot = path.join(projectRoot, 'dist');

async function files(directory, prefix = '') {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = prefix + entry.name;
    if (entry.isDirectory())
      result.push(...(await files(path.join(directory, entry.name), relative + '/')));
    else result.push(relative);
  }
  return result;
}

test('Hosting package keeps page assets and module imports together without publishing private project files', async () => {
  execFileSync(
    process.execPath,
    [path.join(projectRoot, 'backend/prepare-hosting.mjs')],
    { windowsHide: true }
  );
  const config = JSON.parse(
    await readFile(path.join(projectRoot, 'firebase.json'), 'utf8')
  );
  assert.equal(config.hosting.public, 'dist');
  assert.equal(config.hosting.rewrites, undefined);
  assert.deepEqual(config.hosting.predeploy, ['npm run build:hosting']);
  const published = await files(outputRoot);
  const expected = [
    ...(await files(path.join(projectRoot, 'frontend'))),
    ...(await files(path.join(projectRoot, 'api'))).map((file) => 'api/' + file)
  ];
  const vendor = published.filter((file) => file.startsWith('vendor/'));
  assert.ok(vendor.includes('vendor/quill/quill.js'));
  assert.ok(vendor.includes('vendor/quill/quill.snow.css'));
  assert.ok(vendor.includes('vendor/quill/LICENSE'));
  assert.ok(vendor.includes('vendor/pdfmake/pdfmake.min.js'));
  assert.ok(vendor.includes('vendor/pdfmake/vfs_fonts.js'));
  assert.ok(vendor.includes('vendor/pdfmake/LICENSE'));
  assert.ok(vendor.includes('vendor/pdfjs/pdf.mjs'));
  assert.ok(vendor.includes('vendor/pdfjs/pdf.worker.mjs'));
  assert.ok(vendor.some((file) => file.startsWith('vendor/pdfjs/cmaps/')));
  assert.ok(vendor.some((file) => file.startsWith('vendor/pdfjs/standard_fonts/')));
  assert.deepEqual(
    published.filter((file) => !vendor.includes(file)).sort(),
    expected.sort()
  );
  assert.ok(published.includes('index.html'));
  assert.ok(published.includes('workspace.html'));
  assert.ok(published.includes('api/firebase.js'));
  assert.ok(!published.some((file) => /^(backend|tests|node_modules)\//.test(file)));
  assert.ok(!published.some((file) => /\.md$|\.rules$|package.*json$|^\./.test(file)));

  async function check(value, from) {
    const url = new URL(value, 'https://note2learn.test/' + from);
    if (url.origin !== 'https://note2learn.test') return;
    await access(path.join(outputRoot, decodeURIComponent(url.pathname)));
  }

  for (const file of expected) {
    const source = await readFile(path.join(outputRoot, file), 'utf8');
    if (file.endsWith('.js')) {
      for (const match of source.matchAll(
        /(?:from\s+|import\s*\()\s*['"]([^'"]+)['"]/g
      )) {
        await check(match[1], file);
      }
    }
    if (!file.endsWith('.html')) continue;
    const dom = new JSDOM(source);
    for (const element of dom.window.document.querySelectorAll('[src], [href]')) {
      await check(element.getAttribute('src') || element.getAttribute('href'), file);
    }
    dom.window.close();
  }
});
