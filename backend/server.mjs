import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { configureGroqUsage } from './groq-usage.mjs';
import { createGroqHandler } from './pdf-cleanup.mjs';

const projectRoot = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const frontendRoot = path.join(projectRoot, 'frontend');
const port = Number(process.env.PORT || 5173);

const allowedPaths = [
  'index.html',
  'workspace.html',
  'profile.html',
  'login.html',
  'subjects.html',
  'notes.html',
  'note.html',
  'flashcards.html',
  'revision.html',
  'blueprints.html',
  'pdf-import.html',
  'plans.html',
  'quiz.html',
  'owner.html',
  'admin-login.html',
  'assets',
  'css',
  'js',
  'api'
];

const contentTypes = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml'
};

const handleGroq = createGroqHandler({ recordUsage: configureGroqUsage() });
const server = http.createServer(async (request, response) => {
  const route = request.url.split('?')[0];
  if (route === '/api/pdf-cleanup' || route === '/api/generate-flashcards') {
    try {
      await handleGroq(request, response, route === '/api/generate-flashcards' ? 'flashcards' : 'cleanup');
    } catch {
      response.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify({ error: 'Could not read the Groq request.' }));
    }
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405).end('Method not allowed');
    return;
  }

  try {
    const url = new URL(request.url, 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);
    const relativePath = pathname === '/' ? 'index.html' : pathname.slice(1);
    const parts = relativePath.split(/[\\/]/);
    const extension = path.extname(relativePath);

    const pdfAsset = relativePath.match(
      /^vendor\/pdfjs\/(pdf(?:\.worker)?\.mjs|cmaps\/[\w-]+\.bcmap|standard_fonts\/[\w.-]+\.(?:pfb|ttf))$/
    );
    const quillAsset = relativePath.match(/^vendor\/quill\/(quill\.js|quill\.snow\.css)$/);
    const pdfmakeAsset = relativePath.match(/^vendor\/pdfmake\/(pdfmake\.min|vfs_fonts)\.js$/);
    const unsafePath = parts.some((part) => part.startsWith('.') || part.includes(':'));

    if (
      unsafePath ||
      (!pdfAsset && !quillAsset && !pdfmakeAsset && (!allowedPaths.includes(parts[0]) || !contentTypes[extension])) ||
      (parts[0] === 'api' && extension !== '.js')
    ) {
      response.writeHead(404).end('Not found');
      return;
    }

    const directory = pdfAsset
      ? path.join(projectRoot, 'node_modules', 'pdfjs-dist')
      : parts[0] === 'api'
        ? projectRoot
        : quillAsset
          ? path.join(projectRoot, 'node_modules', 'quill', 'dist')
          : pdfmakeAsset
            ? path.join(projectRoot, 'node_modules', 'pdfmake', 'build')
            : frontendRoot;
    const assetPath = pdfAsset?.[1];
    const filePath = path.resolve(
      directory,
      assetPath ? (extension === '.mjs' ? 'legacy/build/' : '') + assetPath : quillAsset?.[1] || (pdfmakeAsset ? pdfmakeAsset[1] + '.js' : relativePath)
    );

    if (!filePath.startsWith(directory + path.sep) || !(await stat(filePath)).isFile()) {
      response.writeHead(404).end('Not found');
      return;
    }

    const body = await readFile(filePath);
    const type =
      contentTypes[extension] ||
      (extension === '.mjs' ? 'text/javascript' : 'application/octet-stream');

    response.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });

    response.end(request.method === 'HEAD' ? undefined : body);
  } catch {
    response.writeHead(404).end('Not found');
  }
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Stop the old preview first.`);
  } else {
    console.error(error.message);
  }
  process.exitCode = 1;
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Note2Learn: http://127.0.0.1:${server.address().port}`);
});
