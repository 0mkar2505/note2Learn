import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const projectRoot = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const frontendRoot = path.join(projectRoot, 'frontend');
const port = Number(process.env.PORT || 5173);

const allowedPaths = [
  'index.html',
  'profile.html',
  'login.html',
  'subjects.html',
  'notes.html',
  'flashcards.html',
  'revision.html',
  'blueprints.html',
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

const server = http.createServer(async (request, response) => {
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

    const unsafePath = parts.some(part => part.startsWith('.') || part.includes(':'));

    if (
      unsafePath ||
      !allowedPaths.includes(parts[0]) ||
      !contentTypes[extension] ||
      (parts[0] === 'api' && extension !== '.js')
    ) {
      response.writeHead(404).end('Not found');
      return;
    }

    const directory = parts[0] === 'api' ? projectRoot : frontendRoot;
    const filePath = path.resolve(directory, relativePath);

    if (!filePath.startsWith(directory + path.sep) || !(await stat(filePath)).isFile()) {
      response.writeHead(404).end('Not found');
      return;
    }

    const body = await readFile(filePath);

    response.writeHead(200, {
      'Content-Type': `${contentTypes[extension]}; charset=utf-8`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });

    response.end(request.method === 'HEAD' ? undefined : body);
  } catch {
    response.writeHead(404).end('Not found');
  }
});

server.on('error', error => {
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
