import { cp, lstat, mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const outputRoot = path.join(projectRoot, 'dist');
const frontendRoot = path.join(projectRoot, 'frontend');
const extensions = new Set([
  '.html',
  '.css',
  '.js',
  '.svg',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.ico',
  '.woff',
  '.woff2'
]);

if (path.dirname(outputRoot) !== projectRoot || path.basename(outputRoot) !== 'dist') {
  throw new Error('The publish folder must be dist inside this project.');
}

const existing = await lstat(outputRoot).catch((error) => {
  if (error.code !== 'ENOENT') throw error;
  return null;
});
if (existing && (!existing.isDirectory() || existing.isSymbolicLink())) {
  throw new Error('The publish folder must be a normal directory, not a file or link.');
}

await rm(outputRoot, { recursive: true, force: true });
await mkdir(outputRoot);
await cp(frontendRoot, outputRoot, {
  recursive: true,
  filter: async (source) => {
    if (path.basename(source).startsWith('.')) return false;
    const entry = await lstat(source);
    if (entry.isSymbolicLink()) return false;
    return entry.isDirectory() || extensions.has(path.extname(source).toLowerCase());
  }
});

const apiRoot = path.join(projectRoot, 'api');
await mkdir(path.join(outputRoot, 'api'));
for (const file of await readdir(apiRoot, { withFileTypes: true })) {
  if (!file.isFile() || !file.name.endsWith('.js') || file.name.startsWith('.')) continue;
  await cp(path.join(apiRoot, file.name), path.join(outputRoot, 'api', file.name));
}

const pdfRoot = path.join(projectRoot, 'node_modules', 'pdfjs-dist');
const pdfOutput = path.join(outputRoot, 'vendor', 'pdfjs');
await mkdir(pdfOutput, { recursive: true });
for (const name of ['pdf.mjs', 'pdf.worker.mjs']) {
  await cp(path.join(pdfRoot, 'legacy', 'build', name), path.join(pdfOutput, name));
}
for (const name of ['cmaps', 'standard_fonts']) {
  await cp(path.join(pdfRoot, name), path.join(pdfOutput, name), { recursive: true });
}
await cp(path.join(pdfRoot, 'LICENSE'), path.join(pdfOutput, 'LICENSE'));

const quillRoot = path.join(projectRoot, 'node_modules', 'quill');
const quillOutput = path.join(outputRoot, 'vendor', 'quill');
await mkdir(quillOutput, { recursive: true });
for (const name of ['quill.js', 'quill.snow.css']) {
  await cp(path.join(quillRoot, 'dist', name), path.join(quillOutput, name));
}
await cp(path.join(quillRoot, 'LICENSE'), path.join(quillOutput, 'LICENSE'));

const pdfmakeRoot = path.join(projectRoot, 'node_modules', 'pdfmake');
const pdfmakeOutput = path.join(outputRoot, 'vendor', 'pdfmake');
await mkdir(pdfmakeOutput, { recursive: true });
for (const name of ['pdfmake.min.js', 'vfs_fonts.js']) {
  await cp(path.join(pdfmakeRoot, 'build', name), path.join(pdfmakeOutput, name));
}
await cp(path.join(pdfmakeRoot, 'LICENSE'), path.join(pdfmakeOutput, 'LICENSE'));

console.log('Hosting files prepared in dist. Source files are unchanged.');
